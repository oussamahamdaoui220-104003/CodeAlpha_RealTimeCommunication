# Communica — Real-Time Communication App
### CodeAlpha Full Stack Internship — Task 4

A full-featured real-time communication platform built with Django, Django Channels, and WebRTC.

---

## Features

- **Video Calling** — Multi-user WebRTC video/audio calls
- **Screen Sharing** — Share your screen during calls
- **Whiteboard** — Collaborative real-time drawing board (pen, line, rect, circle, eraser)
- **File Sharing** — Upload and share files in rooms (up to 50MB)
- **Real-Time Chat** — Instant messaging via WebSockets
- **User Authentication** — Register/Login with encrypted sessions
- **Data Encryption** — HTTPS/WSS ready, Django security middleware
- **Room Management** — Create public or private rooms

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Backend | Django 4.2, Django Channels 4 |
| WebSockets | Daphne ASGI server |
| Video/Audio | WebRTC (browser native) |
| Real-Time | Django Channels + InMemoryChannelLayer |
| Database | SQLite (dev) / PostgreSQL (prod) |
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Auth | Django built-in auth |

---

## Setup

### 1. Create virtual environment
```bash
cd backend
python -m venv venv
venv\Scripts\activate        # Windows
# source venv/bin/activate   # Mac/Linux
```

### 2. Install dependencies
```bash
pip install -r requirements.txt
```

### 3. Run migrations
```bash
python manage.py migrate
```

### 4. Create superuser (optional)
```bash
python manage.py createsuperuser
```

### 5. Run the server
```bash
python manage.py runserver
```

Open **http://localhost:8000** in your browser.

---

## Project Structure

```
CodeAlpha_RealTimeCommunication/
└── backend/
    ├── config/
    │   ├── settings.py
    │   ├── urls.py
    │   └── asgi.py
    ├── comunicapp/
    │   ├── models.py       (Room, Message, UserProfile)
    │   ├── views.py        (Auth, Room, File upload)
    │   ├── consumers.py    (WebSocket handler)
    │   ├── routing.py      (WS URL routing)
    │   └── signals.py      (Auto profile creation)
    ├── templates/
    │   └── comunicapp/
    │       ├── login.html
    │       ├── register.html
    │       ├── home.html
    │       └── room.html   (Main app page)
    ├── static/
    │   ├── css/main.css
    │   ├── css/room.css
    │   └── js/room.js      (WebRTC + WS + Whiteboard)
    ├── manage.py
    └── requirements.txt
```

---

*Made with ❤️ for CodeAlpha Full Stack Development Internship — Task 4*
