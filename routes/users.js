const express = require('express');
const pool = require('../db');
const auth = require('../middleware/auth');

const router = express.Router();

router.get('/', auth, async (req, res) => {
  const result = await pool.query(
    'SELECT id, name, email, last_seen FROM users WHERE id != $1 ORDER BY name',
    [req.user.id]
  );
  res.json(result.rows);
});

module.exports = router;
