import json
import base64
from channels.generic.websocket import AsyncWebsocketConsumer
from channels.db import database_sync_to_async
from django.contrib.auth.models import User
from .models import Room, Message, UserProfile


class RoomConsumer(AsyncWebsocketConsumer):

    async def connect(self):
        self.room_id = self.scope['url_route']['kwargs']['room_id']
        self.room_group_name = f'room_{self.room_id}'
        self.user = self.scope['user']

        if not self.user.is_authenticated:
            await self.close()
            return

        await self.channel_layer.group_add(self.room_group_name, self.channel_name)
        await self.accept()
        await self.set_user_online(True)

        # Notify others user joined
        await self.channel_layer.group_send(self.room_group_name, {
            'type': 'user_joined',
            'user_id': self.user.id,
            'username': self.user.username,
            'initials': await self.get_initials(),
            'color': await self.get_color(),
        })

    async def disconnect(self, close_code):
        if hasattr(self, 'room_group_name'):
            await self.channel_layer.group_send(self.room_group_name, {
                'type': 'user_left',
                'user_id': self.user.id,
                'username': self.user.username,
            })
            await self.channel_layer.group_discard(self.room_group_name, self.channel_name)
        await self.set_user_online(False)

    async def receive(self, text_data):
        data = json.loads(text_data)
        msg_type = data.get('type')

        handlers = {
            'chat_message': self.handle_chat_message,
            'webrtc_offer': self.handle_webrtc_signal,
            'webrtc_answer': self.handle_webrtc_signal,
            'webrtc_ice_candidate': self.handle_webrtc_signal,
            'whiteboard_draw': self.handle_whiteboard,
            'whiteboard_clear': self.handle_whiteboard_clear,
            'screen_share_start': self.handle_screen_share,
            'screen_share_stop': self.handle_screen_share,
            'file_share': self.handle_file_share,
            'call_request': self.handle_call_request,
            'call_accepted': self.handle_call_signal,
            'call_rejected': self.handle_call_signal,
            'call_ended': self.handle_call_signal,
        }

        handler = handlers.get(msg_type)
        if handler:
            await handler(data)

    async def handle_chat_message(self, data):
        content = data.get('content', '')
        if not content.strip():
            return

        msg = await self.save_message(content, 'text')
        await self.channel_layer.group_send(self.room_group_name, {
            'type': 'chat_message',
            'message_id': msg.id,
            'content': content,
            'sender_id': self.user.id,
            'username': self.user.username,
            'initials': await self.get_initials(),
            'color': await self.get_color(),
            'timestamp': msg.created_at.strftime('%H:%M'),
        })

    async def handle_webrtc_signal(self, data):
        data['sender_id'] = self.user.id
        data['username'] = self.user.username
        await self.channel_layer.group_send(self.room_group_name, {
            'type': 'webrtc_signal',
            **data
        })

    async def handle_whiteboard(self, data):
        await self.channel_layer.group_send(self.room_group_name, {
            'type': 'whiteboard_draw',
            'draw_data': data.get('draw_data'),
            'sender_id': self.user.id,
        })

    async def handle_whiteboard_clear(self, data):
        await self.channel_layer.group_send(self.room_group_name, {
            'type': 'whiteboard_clear',
            'sender_id': self.user.id,
            'username': self.user.username,
        })

    async def handle_screen_share(self, data):
        await self.channel_layer.group_send(self.room_group_name, {
            'type': 'screen_share_update',
            'action': data.get('type'),
            'sender_id': self.user.id,
            'username': self.user.username,
        })

    async def handle_file_share(self, data):
        await self.channel_layer.group_send(self.room_group_name, {
            'type': 'file_shared',
            'file_name': data.get('file_name'),
            'file_url': data.get('file_url'),
            'file_size': data.get('file_size'),
            'sender_id': self.user.id,
            'username': self.user.username,
            'timestamp': data.get('timestamp'),
        })

    async def handle_call_request(self, data):
        await self.channel_layer.group_send(self.room_group_name, {
            'type': 'call_signal',
            'signal_type': 'call_request',
            'sender_id': self.user.id,
            'username': self.user.username,
            'initials': await self.get_initials(),
            'color': await self.get_color(),
        })

    async def handle_call_signal(self, data):
        await self.channel_layer.group_send(self.room_group_name, {
            'type': 'call_signal',
            'signal_type': data.get('type'),
            'sender_id': self.user.id,
            'username': self.user.username,
        })

    # --- Group send handlers ---
    async def chat_message(self, event):
        await self.send(text_data=json.dumps({'type': 'chat_message', **event}))

    async def user_joined(self, event):
        await self.send(text_data=json.dumps({'type': 'user_joined', **event}))

    async def user_left(self, event):
        await self.send(text_data=json.dumps({'type': 'user_left', **event}))

    async def webrtc_signal(self, event):
        if event.get('sender_id') != self.user.id:
            await self.send(text_data=json.dumps(event))

    async def whiteboard_draw(self, event):
        if event.get('sender_id') != self.user.id:
            await self.send(text_data=json.dumps({'type': 'whiteboard_draw', **event}))

    async def whiteboard_clear(self, event):
        await self.send(text_data=json.dumps({'type': 'whiteboard_clear', **event}))

    async def screen_share_update(self, event):
        await self.send(text_data=json.dumps({'type': 'screen_share_update', **event}))

    async def file_shared(self, event):
        await self.send(text_data=json.dumps({'type': 'file_shared', **event}))

    async def call_signal(self, event):
        await self.send(text_data=json.dumps({'type': 'call_signal', **event}))

    # --- DB helpers ---
    @database_sync_to_async
    def save_message(self, content, msg_type):
        room = Room.objects.get(id=self.room_id)
        return Message.objects.create(room=room, sender=self.user, content=content, message_type=msg_type)

    @database_sync_to_async
    def set_user_online(self, status):
        UserProfile.objects.filter(user=self.user).update(is_online=status)

    @database_sync_to_async
    def get_initials(self):
        try:
            return self.user.profile.get_initials()
        except:
            return self.user.username[:2].upper()

    @database_sync_to_async
    def get_color(self):
        try:
            return self.user.profile.avatar_color
        except:
            return '#6c63ff'
