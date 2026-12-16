require('dotenv').config();
const fs = require('fs');
const pool = require('./db');

async function runMigrations() {
  const files = fs.readdirSync('./migrations').sort();

  for (const file of files) {
    const sql = fs.readFileSync('./migrations/' + file, 'utf8');
    await pool.query(sql);
    console.log('Done: ' + file);
  }

  await pool.end();
}

runMigrations();
