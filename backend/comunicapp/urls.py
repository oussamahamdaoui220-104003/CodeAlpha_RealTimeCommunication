from django.urls import path
from . import views

urlpatterns = [
    path('', views.home_view, name='home'),
    path('register/', views.register_view, name='register'),
    path('login/', views.login_view, name='login'),
    path('logout/', views.logout_view, name='logout'),
    path('room/create/', views.create_room, name='create_room'),
    path('room/<uuid:room_id>/', views.room_view, name='room'),
    path('room/<uuid:room_id>/upload/', views.upload_file, name='upload_file'),
    path('room/<uuid:room_id>/messages/', views.get_messages, name='get_messages'),
]
