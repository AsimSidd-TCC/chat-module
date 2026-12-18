const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const pool = require('./db');

// userId -> how many connections (tabs) this user has open
const onlineUsers = {};

function isOnline(userId) {
  return onlineUsers[userId] > 0;
}

async function sendToMembers(io, conversationId, eventName, data) {
  const result = await pool.query(
    'SELECT user_id FROM conversation_members WHERE conversation_id = $1',
    [conversationId]
  );

  for (const row of result.rows) {
    io.to('user_' + row.user_id).emit(eventName, data);
  }
}

function setupSocket(server) {
  const io = new Server(server);

  // Check the token before the connection is accepted
  io.use((socket, next) => {
    const token = socket.handshake.auth.token || socket.handshake.query.token;

    try {
      socket.user = jwt.verify(token, process.env.JWT_SECRET);
      next();
    } catch (err) {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.user.id;
    console.log(socket.user.name + ' connected');

    socket.join('user_' + userId);

    onlineUsers[userId] = (onlineUsers[userId] || 0) + 1;
    if (onlineUsers[userId] === 1) {
      io.emit('user_online', { userId: userId });
    }

    // data = { conversationId, content }
    socket.on('send_message', async (data) => {
      try {
        const { conversationId, content } = data;

        if (!content || content.trim() === '') {
          return socket.emit('error_message', 'Message cannot be empty');
        }

        const member = await pool.query(
          'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
          [conversationId, userId]
        );
        if (member.rows.length === 0) {
          return socket.emit('error_message', 'You are not a member of this chat');
        }

        const result = await pool.query(
          'INSERT INTO messages (conversation_id, sender_id, content) VALUES ($1, $2, $3) RETURNING *',
          [conversationId, userId, content.trim()]
        );
        const message = result.rows[0];
        message.sender_name = socket.user.name;
        message.read_count = 0;

        await sendToMembers(io, conversationId, 'new_message', message);
      } catch (err) {
        console.log(err.message);
        socket.emit('error_message', 'Something went wrong');
      }
    });

    async function sendTyping(data, isTyping) {
      try {
        const member = await pool.query(
          'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
          [data.conversationId, userId]
        );
        if (member.rows.length === 0) return;

        await sendToMembers(io, data.conversationId, 'typing', {
          conversationId: data.conversationId,
          userId: userId,
          name: socket.user.name,
          isTyping: isTyping,
        });
      } catch (err) {
        console.log(err.message);
      }
    }

    socket.on('typing', (data) => sendTyping(data, true));
    socket.on('stop_typing', (data) => sendTyping(data, false));

    socket.on('disconnect', async () => {
      console.log(socket.user.name + ' disconnected');

      onlineUsers[userId] = onlineUsers[userId] - 1;
      if (onlineUsers[userId] > 0) return;

      delete onlineUsers[userId];

      try {
        const result = await pool.query(
          'UPDATE users SET last_seen = NOW() WHERE id = $1 RETURNING last_seen',
          [userId]
        );
        io.emit('user_offline', { userId: userId, lastSeen: result.rows[0].last_seen });
      } catch (err) {
        console.log(err.message);
      }
    });
  });

  return io;
}

module.exports = { setupSocket, sendToMembers, isOnline };
