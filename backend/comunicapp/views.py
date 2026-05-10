from django.shortcuts import render, redirect, get_object_or_404
from django.contrib.auth.decorators import login_required
from django.contrib.auth import login, authenticate, logout
from django.contrib.auth.models import User
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.core.files.storage import default_storage
from django.utils import timezone
import json, os
from .models import Room, Message, UserProfile


def register_view(request):
    if request.user.is_authenticated:
        return redirect('home')
    if request.method == 'POST':
        username = request.POST.get('username', '').strip()
        email = request.POST.get('email', '').strip()
        password = request.POST.get('password', '')
        first_name = request.POST.get('first_name', '').strip()

        if User.objects.filter(username=username).exists():
            return render(request, 'comunicapp/register.html', {'error': 'Username already taken'})

        user = User.objects.create_user(username=username, email=email, password=password, first_name=first_name)
        colors = ['#6c63ff', '#1D9E75', '#D85A30', '#3b82f6', '#ec4899', '#f59e0b']
        color = colors[user.id % len(colors)]
        UserProfile.objects.get_or_create(user=user, defaults={'avatar_color': color})
        login(request, user)
        return redirect('home')

    return render(request, 'comunicapp/register.html')


def login_view(request):
    if request.user.is_authenticated:
        return redirect('home')
    if request.method == 'POST':
        username = request.POST.get('username')
        password = request.POST.get('password')
        user = authenticate(request, username=username, password=password)
        if user:
            login(request, user)
            return redirect('home')
        return render(request, 'comunicapp/login.html', {'error': 'Invalid credentials'})
    return render(request, 'comunicapp/login.html')


def logout_view(request):
    logout(request)
    return redirect('login')


@login_required
def home_view(request):
    rooms = Room.objects.filter(is_active=True).order_by('-created_at')
    return render(request, 'comunicapp/home.html', {'rooms': rooms})


@login_required
def create_room(request):
    if request.method == 'POST':
        name = request.POST.get('name', '').strip()
        room_type = request.POST.get('room_type', 'public')
        if name:
            room = Room.objects.create(name=name, created_by=request.user, room_type=room_type)
            room.participants.add(request.user)
            return redirect('room', room_id=room.id)
    return redirect('home')


@login_required
def room_view(request, room_id):
    room = get_object_or_404(Room, id=room_id, is_active=True)
    room.participants.add(request.user)
    messages = room.messages.select_related('sender', 'sender__profile').order_by('created_at')[:50]
    participants = room.participants.select_related('profile').all()

    msg_data = []
    for m in messages:
        try:
            color = m.sender.profile.avatar_color
            initials = m.sender.profile.get_initials()
        except:
            color = '#6c63ff'
            initials = m.sender.username[:2].upper()
        msg_data.append({
            'id': m.id,
            'content': m.content,
            'sender_id': m.sender.id,
            'username': m.sender.username,
            'initials': initials,
            'color': color,
            'message_type': m.message_type,
            'file_name': m.file_name,
            'file_url': m.file.url if m.file else '',
            'timestamp': m.created_at.strftime('%H:%M'),
        })

    return render(request, 'comunicapp/room.html', {
        'room': room,
        'messages': msg_data,
        'participants': participants,
        'user': request.user,
    })


@login_required
@csrf_exempt
def upload_file(request, room_id):
    if request.method == 'POST' and request.FILES.get('file'):
        room = get_object_or_404(Room, id=room_id)
        f = request.FILES['file']

        if f.size > 52428800:
            return JsonResponse({'error': 'File too large (max 50MB)'}, status=400)

        msg = Message.objects.create(
            room=room,
            sender=request.user,
            message_type='file',
            file=f,
            file_name=f.name,
            file_size=f.size,
        )

        try:
            color = request.user.profile.avatar_color
            initials = request.user.profile.get_initials()
        except:
            color = '#6c63ff'
            initials = request.user.username[:2].upper()

        return JsonResponse({
            'success': True,
            'file_url': msg.file.url,
            'file_name': f.name,
            'file_size': f.size,
            'username': request.user.username,
            'initials': initials,
            'color': color,
            'timestamp': msg.created_at.strftime('%H:%M'),
        })

    return JsonResponse({'error': 'No file'}, status=400)


@login_required
def get_messages(request, room_id):
    room = get_object_or_404(Room, id=room_id)
    messages = room.messages.select_related('sender', 'sender__profile').order_by('created_at')[:100]
    data = []
    for m in messages:
        try:
            color = m.sender.profile.avatar_color
            initials = m.sender.profile.get_initials()
        except:
            color = '#6c63ff'
            initials = m.sender.username[:2].upper()
        data.append({
            'id': m.id,
            'content': m.content,
            'sender': m.sender.username,
            'initials': initials,
            'color': color,
            'timestamp': m.created_at.strftime('%H:%M'),
            'type': m.message_type,
            'file_name': m.file_name,
            'file_url': m.file.url if m.file else '',
        })
    return JsonResponse({'messages': data})
