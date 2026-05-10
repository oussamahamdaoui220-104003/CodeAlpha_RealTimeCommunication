from django.apps import AppConfig

class ComnicappConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'comunicapp'

    def ready(self):
        import comunicapp.signals
