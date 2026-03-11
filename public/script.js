// Состояние приложения
let socket;
let currentUser = null;
let currentChatId = null;
let currentChatUser = null;
let typingTimeout = null;

// Подключение к серверу при загрузке
document.addEventListener('DOMContentLoaded', () => {
    checkAuth();
});

// Проверка авторизации
async function checkAuth() {
    try {
        const response = await fetch('/api/me');
        if (response.ok) {
            currentUser = await response.json();
            showMainApp();
            initSocket();
            loadChats();
        } else {
            showAuthScreen();
        }
    } catch (error) {
        console.error('Ошибка проверки авторизации:', error);
        showAuthScreen();
    }
}

// Показать экран авторизации
function showAuthScreen() {
    document.getElementById('auth-screen').style.display = 'flex';
    document.getElementById('main-app').style.display = 'none';
}

// Показать основное приложение
function showMainApp() {
    document.getElementById('auth-screen').style.display = 'none';
    document.getElementById('main-app').style.display = 'flex';
    
    // Загружаем данные пользователя
    document.getElementById('username').textContent = currentUser.username;
    document.getElementById('user-avatar').textContent = currentUser.avatar || '😺';
}

// Переключение табов (вход/регистрация)
function switchTab(tab) {
    const tabs = document.querySelectorAll('.tab-btn');
    const forms = document.querySelectorAll('.auth-form');
    
    tabs.forEach(t => t.classList.remove('active'));
    forms.forEach(f => f.classList.remove('active'));
    
    if (tab === 'login') {
        tabs[0].classList.add('active');
        document.getElementById('login-form').classList.add('active');
    } else {
        tabs[1].classList.add('active');
        document.getElementById('register-form').classList.add('active');
    }
    
    document.getElementById('auth-error').textContent = '';
}

// Обработка входа
async function handleLogin(event) {
    event.preventDefault();
    
    const username = document.getElementById('login-username').value;
    const password = document.getElementById('login-password').value;
    
    try {
        const response = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        
        const data = await response.json();
        
        if (data.success) {
            currentUser = data.user;
            showMainApp();
            initSocket();
            loadChats();
        } else {
            showAuthError(data.error || 'Ошибка входа');
        }
    } catch (error) {
        showAuthError('Ошибка соединения с сервером');
    }
}

// Обработка регистрации
async function handleRegister(event) {
    event.preventDefault();
    
    const username = document.getElementById('register-username').value;
    const email = document.getElementById('register-email').value;
    const password = document.getElementById('register-password').value;
    const confirm = document.getElementById('register-confirm').value;
    
    if (password !== confirm) {
        showAuthError('Пароли не совпадают');
        return;
    }
    
    if (password.length < 6) {
        showAuthError('Пароль должен быть не менее 6 символов');
        return;
    }
    
    try {
        const response = await fetch('/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, email, password })
        });
        
        const data = await response.json();
        
        if (data.success) {
            currentUser = data.user;
            showMainApp();
            initSocket();
            loadChats();
        } else {
            showAuthError(data.error || 'Ошибка регистрации');
        }
    } catch (error) {
        showAuthError('Ошибка соединения с сервером');
    }
}

// Показать ошибку авторизации
function showAuthError(message) {
    const errorEl = document.getElementById('auth-error');
    errorEl.textContent = message;
    errorEl.style.display = 'block';
    
    setTimeout(() => {
        errorEl.style.display = 'none';
    }, 3000);
}

// Выход из системы
async function handleLogout() {
    try {
        await fetch('/api/logout', { method: 'POST' });
        if (socket) {
            socket.disconnect();
        }
        showAuthScreen();
    } catch (error) {
        console.error('Ошибка выхода:', error);
    }
}

// Инициализация Socket.IO
function initSocket() {
    socket = io({
        auth: { sessionId: document.cookie }
    });
    
    socket.on('connect', () => {
        console.log('Подключено к серверу');
        socket.emit('join', currentUser.id);
    });
    
    socket.on('new_message', (message) => {
        if (currentChatId === message.chat_id) {
            displayMessage(message);
        }
        updateChatList();
    });
    
    socket.on('update_chats', () => {
        updateChatList();
    });
    
    socket.on('user_typing', (data) => {
        if (currentChatId && data.userId === currentChatUser?.id) {
            showTypingIndicator(data.isTyping);
        }
    });
}

// Загрузка списка чатов
async function loadChats() {
    try {
        const response = await fetch('/api/chats');
        const chats = await response.json();
        displayChats(chats);
    } catch (error) {
        console.error('Ошибка загрузки чатов:', error);
    }
}

// Обновление списка чатов
async function updateChatList() {
    await loadChats();
}

// Отображение чатов
function displayChats(chats) {
    const chatsList = document.getElementById('chats-list');
    
    if (chats.length === 0) {
        chatsList.innerHTML = '<div class="loading">Начните общение - найдите друга 🔍</div>';
        return;
    }
    
    chatsList.innerHTML = chats.map(chat => `
        <div class="chat-item ${currentChatId === chat.chat_id ? 'active' : ''}" 
             onclick="openChat(${chat.chat_id}, ${chat.user_id}, '${chat.username}', '${chat.avatar}')">
            <div class="avatar">${chat.avatar || '😺'}</div>
            <div class="chat-info">
                <div class="chat-name">
                    ${chat.username}
                    ${chat.status === 'online' ? '<span style="color: #4caf50;">●</span>' : ''}
                </div>
                <div class="chat-last-message">${chat.last_message || 'Нет сообщений'}</div>
            </div>
            ${chat.unread_count > 0 ? `<span class="unread-badge">${chat.unread_count}</span>` : ''}
            ${chat.last_message_time ? `<div class="chat-time">${new Date(chat.last_message_time).toLocaleTimeString().slice(0,5)}</div>` : ''}
        </div>
    `).join('');
}

// Поиск пользователей
async function searchUsers(query) {
    if (query.length < 2) {
        document.getElementById('search-results').style.display = 'none';
        return;
    }
    
    try {
        const response = await fetch(`/api/users/search?q=${encodeURIComponent(query)}`);
        const users = await response.json();
        
        if (users.length > 0) {
            displaySearchResults(users);
        } else {
            document.getElementById('search-results').style.display = 'none';
        }
    } catch (error) {
        console.error('Ошибка поиска:', error);
    }
}

// Отображение результатов поиска
function displaySearchResults(users) {
    const resultsDiv = document.getElementById('search-results');
    
    resultsDiv.innerHTML = users.map(user => `
        <div class="search-result-item" onclick="startChatWith(${user.id}, '${user.username}', '${user.avatar}')">
            <div class="avatar">${user.avatar || '😺'}</div>
            <div>
                <div>${user.username}</div>
                <small>${user.status === 'online' ? 'В сети' : 'Не в сети'}</small>
            </div>
        </div>
    `).join('');
    
    resultsDiv.style.display = 'block';
}

// Начать чат с пользователем
async function startChatWith(userId, username, avatar) {
    try {
        const response = await fetch('/api/chats', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId })
        });
        
        const data = await response.json();
        
        if (data.chatId) {
            openChat(data.chatId, userId, username, avatar);
            document.getElementById('search-results').style.display = 'none';
            document.getElementById('search-users').value = '';
        }
    } catch (error) {
        console.error('Ошибка создания чата:', error);
    }
}

// Открыть чат
async function openChat(chatId, userId, username, avatar) {
    currentChatId = chatId;
    currentChatUser = { id: userId, username, avatar };
    
    // Обновляем шапку чата
    document.getElementById('chat-header').style.display = 'block';
    document.getElementById('chat-username').textContent = username;
    document.getElementById('chat-avatar').textContent = avatar || '😺';
    
    // Показываем поле ввода
    document.getElementById('message-input-area').style.display = 'flex';
    
    // Убираем заглушку
    document.querySelector('.no-chat-selected').style.display = 'none';
    
    // Загружаем сообщения
    try {
        const response = await fetch(`/api/chats/${chatId}/messages`);
        const messages = await response.json();
        displayMessages(messages);
    } catch (error) {
        console.error('Ошибка загрузки сообщений:', error);
    }
    
    // Обновляем список чатов
    updateChatList();
}

// Отображение сообщений
function displayMessages(messages) {
    const messagesArea = document.getElementById('messages-area');
    
    messagesArea.innerHTML = messages.map(msg => `
        <div class="message ${msg.sender_id === currentUser.id ? 'sent' : 'received'}">
            ${msg.text}
            <div class="message-time">${new Date(msg.created_at).toLocaleTimeString().slice(0,5)}</div>
        </div>
    `).join('');
    
    // Прокрутка вниз
    messagesArea.scrollTop = messagesArea.scrollHeight;
}

// Отображение одного сообщения
function displayMessage(message) {
    const messagesArea = document.getElementById('messages-area');
    
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${message.sender_id === currentUser.id ? 'sent' : 'received'}`;
    msgDiv.innerHTML = `
        ${message.text}
        <div class="message-time">${new Date(message.created_at).toLocaleTimeString().slice(0,5)}</div>
    `;
    
    messagesArea.appendChild(msgDiv);
    messagesArea.scrollTop = messagesArea.scrollHeight;
}

// Отправка сообщения
async function sendMessage() {
    const input = document.getElementById('message-input');
    const text = input.value.trim();
    
    if (text && currentChatId) {
        // Отправляем через сокет
        socket.emit('send_message', {
            chatId: currentChatId,
            senderId: currentUser.id,
            text: text
        });
        
        input.value = '';
    }
}

// Обработка нажатия Enter
function handleKeyPress(event) {
    if (event.key === 'Enter') {
        sendMessage();
    }
}

// Индикатор печатания
let typingTimer;

function handleTyping() {
    if (currentChatId) {
        socket.emit('typing', {
            chatId: currentChatId,
            userId: currentUser.id,
            isTyping: true
        });
        
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => {
            socket.emit('typing', {
                chatId: currentChatId,
                userId: currentUser.id,
                isTyping: false
            });
        }, 1000);
    }
}

// Показать индикатор печатания
function showTypingIndicator(isTyping) {
    const statusEl = document.getElementById('chat-status');
    
    if (isTyping) {
        statusEl.innerHTML = 'печатает <span class="typing-dots">...</span>';
    } else {
        statusEl.innerHTML = 'в сети';
    }
}

// Добавляем обработчик ввода
document.getElementById('message-input').addEventListener('input', handleTyping);