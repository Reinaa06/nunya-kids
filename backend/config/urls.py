from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from core import impact, sync, views

router = DefaultRouter()
router.register("children", views.ChildViewSet, basename="child")
router.register("steps", views.StepViewSet, basename="step")
router.register("reminders", views.ReminderViewSet, basename="reminder")
router.register("contents", views.ContentViewSet, basename="content")
router.register("referrals", views.ReferralViewSet, basename="referral")
router.register("pro/appointments", views.ProAppointmentViewSet, basename="pro-appointment")
router.register("tasks", views.TaskViewSet, basename="task")
router.register("births", views.BirthRecordViewSet, basename="birth")
router.register("requests", views.ServiceRequestViewSet, basename="request")
router.register("conversations", views.ConversationViewSet, basename="conversation")
router.register("structures", views.StructureViewSet, basename="structure")
router.register("admin/users", views.AdminUserViewSet, basename="admin-user")
router.register("admin/access-logs", views.AccessLogViewSet, basename="access-log")

urlpatterns = [
    path("django-admin/", admin.site.urls),
    path("api/health/", views.HealthView.as_view()),
    path("api/auth/login/", views.LoginView.as_view()),
    path("api/auth/logout/", views.LogoutView.as_view()),
    path("api/auth/register/", views.RegisterView.as_view()),
    path("api/auth/me/", views.MeView.as_view()),
    path("api/dashboard/", views.DashboardView.as_view()),
    path("api/journey-template/", views.JourneyTemplateView.as_view()),
    path("api/sync/batch/", sync.SyncBatchView.as_view()),
    path("api/sync/changes/", sync.SyncChangesView.as_view()),
    path("api/sync/ping/", sync.SyncPingView.as_view()),
    path("api/admin/impact/", impact.ImpactView.as_view()),
    path("api/ussd/simulate/", impact.UssdSimulateView.as_view()),
    path("api/", include(router.urls)),
]
