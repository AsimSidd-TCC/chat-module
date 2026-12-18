# Chat Module

A simple real-time chat backend built with **Node.js, Express, PostgreSQL and Socket.IO**.

Features:
- Register / login with JWT
- One-to-one chat (the same two users always share one conversation)
- Group chat (only the admin can add or remove members)
- Real-time messages (only members of a chat receive them)
- Message history with pagination (30 at a time)
- Conversation list with last message and unread count
- Online / offline status with last seen
- Typing indicator
- Read receipts (Sent / Seen, and "Seen by N" in groups)

## Requirements

- Node.js 18 or newer
- PostgreSQL

## How to start

**1. Install packages**
```bash
npm install
```

**2. Create the database** (in psql or pgAdmin)
```sql
CREATE DATABASE chat_module;
```

**3. Create the `.env` file.** Copy `.env.example` to `.env` and put in your own PostgreSQL password:
```
PORT=3000
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=chat_module
JWT_SECRET=mysecret
```

**4. Create the tables** (runs every file in `migrations/` in order)
```bash
npm run migrate
```

**5. Start the server**
```bash
npm start
```
You should see `Server running on port 3000`.

## Test page (two browsers)

Open `http://localhost:3000` in two browser windows, for example Chrome and an Edge or incognito window. Register or log in as a different user in each window, then chat between them. Each browser tab keeps its own login, so two tabs of the same browser also work.

## Postman

Import `postman/chat-module.postman_collection.json`.

1. Run **Auth → Register** (or **Login**). The token is saved into the `{{token}}` variable automatically.
2. All other requests use that token.
3. Change the collection variables `userId`, `conversationId` and `groupId` to match your data.

## REST API

All routes except register and login need the header `Authorization: Bearer <token>`.

| Method | URL | Body | What it does |
|---|---|---|---|
| POST | /api/auth/register | `{ name, email, password }` | Create account, returns user + token |
| POST | /api/auth/login | `{ email, password }` | Login, returns user + token |
| GET | /api/users | | All other users with `is_online` and `last_seen` |
| GET | /api/conversations | | My chats with last message and unread count |
| POST | /api/conversations/direct | `{ userId }` | Open (or create) a one-to-one chat |
| POST | /api/conversations/group | `{ name, memberIds: [2, 3] }` | Create a group, I become admin |
| POST | /api/conversations/:id/members | `{ userId }` | Add member (admin only) |
| DELETE | /api/conversations/:id/members/:userId | | Remove member (admin only) |
| POST | /api/conversations/:id/messages | `{ content }` | Send a message |
| GET | /api/conversations/:id/messages?before=&limit= | | Get messages, newest 30 by default |
| POST | /api/conversations/:id/read | | Mark all messages in the chat as read |

## Socket events

Connect with the token, for example `io({ auth: { token } })`.
In Postman (Socket.IO request) you can use `http://localhost:3000?token=<token>` instead.

**Client sends**

| Event | Data |
|---|---|
| `send_message` | `{ conversationId, content }` |
| `typing` | `{ conversationId }` |
| `stop_typing` | `{ conversationId }` |

**Server sends**

| Event | Data | Sent to |
|---|---|---|
| `new_message` | the message row + `sender_name`, `read_count` | members of the chat |
| `messages_read` | `{ conversationId, userId, lastReadMessageId }` | members of the chat |
| `typing` | `{ conversationId, userId, name, isTyping }` | members of the chat |
| `user_online` | `{ userId }` | everyone |
| `user_offline` | `{ userId, lastSeen }` | everyone |
| `error_message` | text | only the sender |

## Project structure

```
server.js              starts Express + Socket.IO
db.js                  PostgreSQL connection
migrate.js             runs the SQL files in migrations/
migrations/            table definitions (users, conversations, members, messages)
middleware/auth.js     checks the JWT token on API routes
routes/auth.js         register / login
routes/users.js        user list with online status
routes/conversations.js chats, groups, messages, read receipts
socket.js              real-time part (messages, typing, online status)
public/index.html      simple test page
postman/               Postman collection
```
