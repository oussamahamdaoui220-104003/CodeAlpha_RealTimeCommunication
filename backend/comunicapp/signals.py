from django.db.models.signals import post_save
from django.contrib.auth.models import User
from django.dispatch import receiver

@receiver(post_save, sender=User)
def create_profile(sender, instance, created, **kwargs):
    if created:
        try:
            from .models import UserProfile
            colors = ['#6c63ff', '#1D9E75', '#D85A30', '#3b82f6', '#ec4899', '#f59e0b']
            color = colors[instance.id % len(colors)]
            UserProfile.objects.get_or_create(user=instance, defaults={'avatar_color': color})
        except Exception:
            pass