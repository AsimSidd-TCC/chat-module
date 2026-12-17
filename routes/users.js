const express = require('express');
const pool = require('../db');
const auth = require('../middleware/auth');
const { isOnline } = require('../socket');

const router = express.Router();

router.get('/', auth, async (req, res) => {
  const result = await pool.query(
    'SELECT id, name, email, last_seen FROM users WHERE id != $1 ORDER BY name',
    [req.user.id]
  );

  const users = result.rows.map((user) => {
    user.is_online = isOnline(user.id);
    return user;
  });

  res.json(users);
});

module.exports = router;
