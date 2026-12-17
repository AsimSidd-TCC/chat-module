require('dotenv').config();
const express = require('express');
const http = require('http');
const pool = require('./db');
const { setupSocket } = require('./socket');

const app = express();
app.use(express.json());

app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/conversations', require('./routes/conversations'));

app.get('/', (req, res) => {
  res.send('Chat server is running');
});

app.get('/db-test', async (req, res) => {
  const result = await pool.query('SELECT NOW()');
  res.json(result.rows[0]);
});

const server = http.createServer(app);
const io = setupSocket(server);
app.set('io', io);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('Server running on port ' + PORT);
});
