from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import AccessLog, Child, CommunityTask, Content, JourneyStep, Referral, Reminder, Structure, User


@admin.register(User)
class NunyaUserAdmin(UserAdmin):
    list_display = ("username", "display_name", "role", "structure", "is_active")
    list_filter = ("role", "is_active")
    fieldsets = UserAdmin.fieldsets + (
        ("NUNYA KIDS", {"fields": ("role", "display_name", "phone", "structure", "preferred_language",
                                   "sms_reminders")}),
    )


@admin.register(Referral)
class ReferralAdmin(admin.ModelAdmin):
    list_display = ("reference", "child", "from_structure", "to_structure", "status", "created_at")
    list_filter = ("status",)


@admin.register(Content)
class ContentAdmin(admin.ModelAdmin):
    list_display = ("title", "category", "language", "status")
    list_filter = ("status", "language", "category")


@admin.register(AccessLog)
class AccessLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "user", "action", "resource", "object_ref")
    readonly_fields = [f.name for f in AccessLog._meta.fields]


for m in (Structure, Child, JourneyStep, Reminder, CommunityTask):
    admin.site.register(m)
