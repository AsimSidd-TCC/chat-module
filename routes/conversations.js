const express = require('express');
const pool = require('../db');
const auth = require('../middleware/auth');
const { sendToMembers } = require('../socket');

const router = express.Router();

router.get('/', auth, async (req, res) => {
  const result = await pool.query(
    `SELECT
       c.id,
       c.type,
       COALESCE(c.name, (
         SELECT u.name FROM conversation_members m2
         JOIN users u ON u.id = m2.user_id
         WHERE m2.conversation_id = c.id AND m2.user_id != $1
         LIMIT 1
       )) AS chat_name,
       (SELECT content FROM messages
        WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) AS last_message,
       (SELECT created_at FROM messages
        WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) AS last_message_time,
       (SELECT COUNT(*) FROM messages
        WHERE conversation_id = c.id
          AND id > m.last_read_message_id
          AND sender_id != $1)::int AS unread_count
     FROM conversations c
     JOIN conversation_members m ON m.conversation_id = c.id
     WHERE m.user_id = $1
     ORDER BY last_message_time DESC NULLS LAST`,
    [req.user.id]
  );

  res.json(result.rows);
});

router.post('/direct', auth, async (req, res) => {
  const myId = req.user.id;
  const otherUserId = req.body.userId;

  if (!otherUserId) {
    return res.status(400).json({ message: 'userId is required' });
  }

  if (otherUserId == myId) {
    return res.status(400).json({ message: 'You cannot chat with yourself' });
  }

  const userResult = await pool.query('SELECT id FROM users WHERE id = $1', [otherUserId]);
  if (userResult.rows.length === 0) {
    return res.status(404).json({ message: 'User not found' });
  }

  const existing = await pool.query(
    `SELECT c.* FROM conversations c
     JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = $1
     JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = $2
     WHERE c.type = 'direct'`,
    [myId, otherUserId]
  );

  if (existing.rows.length > 0) {
    return res.json(existing.rows[0]);
  }

  const newConversation = await pool.query(
    "INSERT INTO conversations (type, created_by) VALUES ('direct', $1) RETURNING *",
    [myId]
  );
  const conversation = newConversation.rows[0];

  await pool.query(
    'INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)',
    [conversation.id, myId, otherUserId]
  );

  res.json(conversation);
});

router.post('/group', auth, async (req, res) => {
  const myId = req.user.id;
  const { name, memberIds } = req.body;

  if (!name) {
    return res.status(400).json({ message: 'Group name is required' });
  }

  if (!Array.isArray(memberIds) || memberIds.length === 0) {
    return res.status(400).json({ message: 'memberIds must be a list of user ids' });
  }

  const newGroup = await pool.query(
    "INSERT INTO conversations (type, name, created_by) VALUES ('group', $1, $2) RETURNING *",
    [name, myId]
  );
  const group = newGroup.rows[0];

  await pool.query(
    "INSERT INTO conversation_members (conversation_id, user_id, role) VALUES ($1, $2, 'admin')",
    [group.id, myId]
  );

  for (const userId of memberIds) {
    await pool.query(
      'INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [group.id, userId]
    );
  }

  res.json(group);
});

async function isGroupAdmin(conversationId, userId) {
  const result = await pool.query(
    `SELECT m.role FROM conversation_members m
     JOIN conversations c ON c.id = m.conversation_id
     WHERE m.conversation_id = $1 AND m.user_id = $2 AND c.type = 'group'`,
    [conversationId, userId]
  );
  return result.rows.length > 0 && result.rows[0].role === 'admin';
}

router.post('/:id/members', auth, async (req, res) => {
  const groupId = req.params.id;
  const userId = req.body.userId;

  if (!(await isGroupAdmin(groupId, req.user.id))) {
    return res.status(403).json({ message: 'Only the group admin can add members' });
  }

  const userResult = await pool.query('SELECT id FROM users WHERE id = $1', [userId]);
  if (userResult.rows.length === 0) {
    return res.status(404).json({ message: 'User not found' });
  }

  const result = await pool.query(
    'INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [groupId, userId]
  );

  if (result.rowCount === 0) {
    return res.status(400).json({ message: 'User is already in the group' });
  }

  res.json({ message: 'Member added' });
});

router.delete('/:id/members/:userId', auth, async (req, res) => {
  const groupId = req.params.id;
  const userId = req.params.userId;

  if (!(await isGroupAdmin(groupId, req.user.id))) {
    return res.status(403).json({ message: 'Only the group admin can remove members' });
  }

  if (userId == req.user.id) {
    return res.status(400).json({ message: 'Admin cannot remove themselves' });
  }

  const result = await pool.query(
    'DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
    [groupId, userId]
  );

  if (result.rowCount === 0) {
    return res.status(404).json({ message: 'User is not in this group' });
  }

  res.json({ message: 'Member removed' });
});

async function isMember(conversationId, userId) {
  const result = await pool.query(
    'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
    [conversationId, userId]
  );
  return result.rows.length > 0;
}

router.post('/:id/messages', auth, async (req, res) => {
  const conversationId = req.params.id;
  const content = req.body.content;

  if (!content || content.trim() === '') {
    return res.status(400).json({ message: 'Message cannot be empty' });
  }

  if (!(await isMember(conversationId, req.user.id))) {
    return res.status(403).json({ message: 'You are not a member of this chat' });
  }

  const result = await pool.query(
    'INSERT INTO messages (conversation_id, sender_id, content) VALUES ($1, $2, $3) RETURNING *',
    [conversationId, req.user.id, content.trim()]
  );
  const message = result.rows[0];
  message.sender_name = req.user.name;
  message.read_count = 0;

  await sendToMembers(req.app.get('io'), conversationId, 'new_message', message);

  res.json(message);
});

router.get('/:id/messages', auth, async (req, res) => {
  const conversationId = req.params.id;
  const before = req.query.before;
  const limit = Math.min(Number(req.query.limit) || 30, 100);

  if (!(await isMember(conversationId, req.user.id))) {
    return res.status(403).json({ message: 'You are not a member of this chat' });
  }

  let result;

  if (before) {
    result = await pool.query(
      `SELECT m.*, u.name AS sender_name,
         (SELECT COUNT(*) FROM conversation_members cm
          WHERE cm.conversation_id = m.conversation_id
            AND cm.user_id != m.sender_id
            AND cm.last_read_message_id >= m.id)::int AS read_count
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = $1 AND m.id < $2
       ORDER BY m.id DESC
       LIMIT $3`,
      [conversationId, before, limit]
    );
  } else {
    result = await pool.query(
      `SELECT m.*, u.name AS sender_name,
         (SELECT COUNT(*) FROM conversation_members cm
          WHERE cm.conversation_id = m.conversation_id
            AND cm.user_id != m.sender_id
            AND cm.last_read_message_id >= m.id)::int AS read_count
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = $1
       ORDER BY m.id DESC
       LIMIT $2`,
      [conversationId, limit]
    );
  }

  const messages = result.rows.reverse();
  res.json(messages);
});

router.post('/:id/read', auth, async (req, res) => {
  const conversationId = req.params.id;

  if (!(await isMember(conversationId, req.user.id))) {
    return res.status(403).json({ message: 'You are not a member of this chat' });
  }

  const last = await pool.query(
    'SELECT MAX(id) AS last_id FROM messages WHERE conversation_id = $1',
    [conversationId]
  );
  const lastId = last.rows[0].last_id || 0;

  await pool.query(
    'UPDATE conversation_members SET last_read_message_id = $1 WHERE conversation_id = $2 AND user_id = $3',
    [lastId, conversationId, req.user.id]
  );

  await sendToMembers(req.app.get('io'), conversationId, 'messages_read', {
    conversationId: Number(conversationId),
    userId: req.user.id,
    lastReadMessageId: lastId,
  });

  res.json({ lastReadMessageId: lastId });
});

module.exports = router;
