CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id INTEGER REFERENCES conversations(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(10) DEFAULT 'member',
  last_read_message_id INTEGER DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id)
);
