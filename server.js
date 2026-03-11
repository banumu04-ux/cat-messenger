const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const multer = require('multer');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const { Server } = require('socket.io');
const http = require('http');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Настройка базы данных
const db = new sqlite3.Database('./data/messenger.db');

// Создание таблиц
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE,
        password TEXT,
        avatar TEXT,
        email TEXT,
        status TEXT DEFAULT 'offline',
        last_seen DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS chats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user1_id INTEGER,
        user2_id INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(user1_id) REFERENCES users(id),
        FOREIGN KEY(user2_id) REFERENCES users(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id INTEGER,
        sender_id INTEGER,
        text TEXT,
        image TEXT,
        read BOOLEAN DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(chat_id) REFERENCES chats(id),
        FOREIGN KEY(sender_id) REFERENCES users(id)
    )`);
});

// Middleware
app.use(express.json());
app.use(express.static('public'));
app.use(session({
    secret: 'cat-secret-key-2024',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 30 * 24 * 60 * 60 * 1000 } // 30 дней
}));

// Настройка загрузки файлов
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'public/uploads/');
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

// Создаем папку для загрузок
const fs = require('fs');
if (!fs.existsSync('public/uploads')) {
    fs.mkdirSync('public/uploads', { recursive: true });
}
const fs = require('fs');
const path = require('path');

const dbDir = path.join(__dirname, 'data');
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
    console.log('📁 Папка data создана автоматически');
}

// ============= API РОУТЫ =============

// Регистрация
app.post('/api/register', async (req, res) => {
    const { username, password, email } = req.body;
    
    if (!username || !password) {
        return res.status(400).json({ error: 'Имя и пароль обязательны' });
    }
    
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        
        db.run(
            'INSERT INTO users (username, password, email, avatar) VALUES (?, ?, ?, ?)',
            [username, hashedPassword, email, '😺'],
            function(err) {
                if (err) {
                    if (err.message.includes('UNIQUE')) {
                        return res.status(400).json({ error: 'Пользователь уже существует' });
                    }
                    return res.status(500).json({ error: 'Ошибка базы данных' });
                }
                
                req.session.userId = this.lastID;
                req.session.username = username;
                
                res.json({ 
                    success: true, 
                    user: { 
                        id: this.lastID, 
                        username, 
                        avatar: '😺' 
                    } 
                });
            }
        );
    } catch (error) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Вход
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    
    db.get('SELECT * FROM users WHERE username = ?', [username], async (err, user) => {
        if (err || !user) {
            return res.status(401).json({ error: 'Неверное имя или пароль' });
        }
        
        const valid = await bcrypt.compare(password, user.password);
        if (!valid) {
            return res.status(401).json({ error: 'Неверное имя или пароль' });
        }
        
        req.session.userId = user.id;
        req.session.username = user.username;
        
        // Обновляем статус
        db.run('UPDATE users SET status = ?, last_seen = ? WHERE id = ?', 
            ['online', new Date().toISOString(), user.id]);
        
        res.json({ 
            success: true, 
            user: { 
                id: user.id, 
                username: user.username, 
                avatar: user.avatar 
            } 
        });
    });
});

// Выход
app.post('/api/logout', (req, res) => {
    if (req.session.userId) {
        db.run('UPDATE users SET status = ?, last_seen = ? WHERE id = ?', 
            ['offline', new Date().toISOString(), req.session.userId]);
    }
    
    req.session.destroy();
    res.json({ success: true });
});

// Получить текущего пользователя
app.get('/api/me', (req, res) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Не авторизован' });
    }
    
    db.get('SELECT id, username, avatar, email, status FROM users WHERE id = ?', 
        [req.session.userId], (err, user) => {
        if (err || !user) {
            return res.status(404).json({ error: 'Пользователь не найден' });
        }
        res.json(user);
    });
});

// Поиск пользователей
app.get('/api/users/search', (req, res) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Не авторизован' });
    }
    
    const query = req.query.q || '';
    
    db.all(
        `SELECT id, username, avatar, status 
         FROM users 
         WHERE username LIKE ? AND id != ? 
         LIMIT 20`,
        [`%${query}%`, req.session.userId],
        (err, users) => {
            if (err) {
                return res.status(500).json({ error: 'Ошибка поиска' });
            }
            res.json(users);
        }
    );
});

// Создать или получить чат
app.post('/api/chats', (req, res) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Не авторизован' });
    }
    
    const { userId } = req.body;
    
    db.get(
        `SELECT * FROM chats 
         WHERE (user1_id = ? AND user2_id = ?) 
         OR (user1_id = ? AND user2_id = ?)`,
        [req.session.userId, userId, userId, req.session.userId],
        (err, existingChat) => {
            if (err) {
                return res.status(500).json({ error: 'Ошибка базы данных' });
            }
            
            if (existingChat) {
                return res.json({ chatId: existingChat.id });
            }
            
            db.run(
                'INSERT INTO chats (user1_id, user2_id) VALUES (?, ?)',
                [req.session.userId, userId],
                function(err) {
                    if (err) {
                        return res.status(500).json({ error: 'Ошибка создания чата' });
                    }
                    res.json({ chatId: this.lastID });
                }
            );
        }
    );
});

// Получить чаты пользователя
app.get('/api/chats', (req, res) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Не авторизован' });
    }
    
    db.all(
        `SELECT 
            c.id as chat_id,
            u.id as user_id,
            u.username,
            u.avatar,
            u.status,
            (SELECT text FROM messages WHERE chat_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message,
            (SELECT created_at FROM messages WHERE chat_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message_time,
            (SELECT COUNT(*) FROM messages WHERE chat_id = c.id AND sender_id != ? AND read = 0) as unread_count
         FROM chats c
         JOIN users u ON (u.id = CASE WHEN c.user1_id = ? THEN c.user2_id ELSE c.user1_id END)
         WHERE c.user1_id = ? OR c.user2_id = ?
         ORDER BY last_message_time DESC`,
        [req.session.userId, req.session.userId, req.session.userId, req.session.userId],
        (err, chats) => {
            if (err) {
                return res.status(500).json({ error: 'Ошибка загрузки чатов' });
            }
            res.json(chats);
        }
    );
});

// Получить сообщения чата
app.get('/api/chats/:chatId/messages', (req, res) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Не авторизован' });
    }
    
    db.all(
        `SELECT * FROM messages 
         WHERE chat_id = ? 
         ORDER BY created_at ASC`,
        [req.params.chatId],
        (err, messages) => {
            if (err) {
                return res.status(500).json({ error: 'Ошибка загрузки сообщений' });
            }
            
            // Отмечаем сообщения как прочитанные
            db.run(
                'UPDATE messages SET read = 1 WHERE chat_id = ? AND sender_id != ?',
                [req.params.chatId, req.session.userId]
            );
            
            res.json(messages);
        }
    );
});

// Загрузка аватарки
app.post('/api/upload-avatar', upload.single('avatar'), (req, res) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Не авторизован' });
    }
    
    const avatarUrl = `/uploads/${req.file.filename}`;
    
    db.run(
        'UPDATE users SET avatar = ? WHERE id = ?',
        [avatarUrl, req.session.userId],
        (err) => {
            if (err) {
                return res.status(500).json({ error: 'Ошибка обновления аватарки' });
            }
            res.json({ avatar: avatarUrl });
        }
    );
});

// ============= SOCKET.IO =============

io.use((socket, next) => {
    const sessionId = socket.handshake.auth.sessionId;
    // Здесь должна быть проверка сессии, для простоты пропускаем
    next();
});

io.on('connection', (socket) => {
    console.log('Пользователь подключился:', socket.id);
    
    socket.on('join', (userId) => {
        socket.join(`user_${userId}`);
        console.log(`Пользователь ${userId} присоединился к комнате`);
    });
    
    socket.on('send_message', async (data) => {
        const { chatId, senderId, text } = data;
        
        // Сохраняем в базу
        db.run(
            'INSERT INTO messages (chat_id, sender_id, text) VALUES (?, ?, ?)',
            [chatId, senderId, text],
            function(err) {
                if (err) {
                    console.error('Ошибка сохранения сообщения:', err);
                    return;
                }
                
                const message = {
                    id: this.lastID,
                    chat_id: chatId,
                    sender_id: senderId,
                    text: text,
                    created_at: new Date().toISOString()
                };
                
                // Получаем участников чата
                db.get(
                    'SELECT user1_id, user2_id FROM chats WHERE id = ?',
                    [chatId],
                    (err, chat) => {
                        if (err || !chat) return;
                        
                        // Отправляем сообщение обоим участникам
                        io.to(`user_${chat.user1_id}`).to(`user_${chat.user2_id}`).emit('new_message', message);
                        
                        // Обновляем список чатов у обоих
                        io.to(`user_${chat.user1_id}`).emit('update_chats');
                        io.to(`user_${chat.user2_id}`).emit('update_chats');
                    }
                );
            }
        );
    });
    
    socket.on('typing', (data) => {
        const { chatId, userId, isTyping } = data;
        
        db.get(
            'SELECT user1_id, user2_id FROM chats WHERE id = ?',
            [chatId],
            (err, chat) => {
                if (err || !chat) return;
                
                const recipientId = chat.user1_id === userId ? chat.user2_id : chat.user1_id;
                io.to(`user_${recipientId}`).emit('user_typing', { userId, isTyping });
            }
        );
    });
    
    socket.on('disconnect', () => {
        console.log('Пользователь отключился:', socket.id);
    });
});

// Запуск сервера
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Сервер запущен на порту ${PORT}`);
});