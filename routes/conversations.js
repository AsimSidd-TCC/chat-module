const express = require('express');
const pool = require('../db');
const auth = require('../middleware/auth');

const router = express.Router();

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

module.exports = router;
