from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from core import accounts, assistant, collect, impact, privacy, sync, ussd, views, voices

router = DefaultRouter()
router.register("children", views.ChildViewSet, basename="child")
router.register("steps", views.StepViewSet, basename="step")
router.register("reminders", views.ReminderViewSet, basename="reminder")
router.register("contents", views.ContentViewSet, basename="content")
router.register("videos", views.VideoViewSet, basename="video")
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
    path("api/health/", views.HealthView.as_view()),
    path("api/auth/login/", accounts.LoginView.as_view()),
    path("api/auth/login/code/", accounts.LoginCodeView.as_view()),
    path("api/auth/logout/", accounts.LogoutView.as_view()),
    path("api/auth/register/", accounts.RegisterView.as_view()),
    path("api/auth/me/", accounts.MeView.as_view()),
    path("api/auth/password/", accounts.PasswordView.as_view()),
    path("api/auth/password/forgot/", accounts.ForgotPasswordView.as_view()),
    path("api/auth/password/reset/", accounts.ResetPasswordView.as_view()),
    path("api/auth/phone/", accounts.PhoneView.as_view()),
    path("api/auth/phone/confirm/", accounts.PhoneConfirmView.as_view()),
    path("api/auth/sessions/", accounts.SessionsView.as_view()),
    path("api/auth/sessions/<int:pk>/", accounts.SessionsView.as_view()),
    path("api/auth/terms/", privacy.TermsView.as_view()),
    path("api/auth/export/", privacy.ExportAccountView.as_view()),
    path("api/auth/delete/", privacy.DeleteAccountView.as_view()),
    path("api/privacy/", privacy.PrivacyInfoView.as_view()),
    path("api/dashboard/", views.DashboardView.as_view()),
    path("api/journey-template/", views.JourneyTemplateView.as_view()),
    path("api/localities/", views.LocalitiesView.as_view()),
    path("api/patients/", views.PatientsView.as_view()),
    path("api/patients/<int:child_id>/end/", views.PatientEndView.as_view()),
    path("api/patients/<int:child_id>/slots/", views.PatientSlotsView.as_view()),
    path("api/admin/reviews/", views.AdminReviewsView.as_view()),
    path("api/admin/reviews/<int:pk>/<str:action>/", views.AdminReviewsView.as_view()),
    path("api/sync/batch/", sync.SyncBatchView.as_view()),
    path("api/sync/changes/", sync.SyncChangesView.as_view()),
    path("api/sync/ping/", sync.SyncPingView.as_view()),
    path("api/assistant/", assistant.AssistantView.as_view()),
    path("api/voices/audio/<str:signed>/", voices.VoiceAudioView.as_view()),
    path("api/voices/studio/<str:token>/", voices.VoiceStudioView.as_view()),
    path("api/voices/gifts/", voices.VoiceGiftsView.as_view()),
    path("api/voices/gifts/<int:pk>/", voices.VoiceGiftView.as_view()),
    path("api/voices/gifts/audio/<str:signed>/", voices.VoiceGiftAudioView.as_view()),
    path("api/admin/voice-gifts/", voices.AdminVoiceGiftsView.as_view()),
    path("api/admin/voice-gifts/<int:pk>/<str:action>/", voices.AdminVoiceGiftsView.as_view()),
    path("api/voices/<str:language>/", voices.VoicesView.as_view()),
    path("api/admin/voices/<str:action>/", voices.AdminVoicesView.as_view()),
    path("api/collect/join/", collect.JoinView.as_view()),
    path("api/collect/me/", collect.MeView.as_view()),
    path("api/collect/next/", collect.NextView.as_view()),
    path("api/collect/stats/", collect.StatsView.as_view()),
    path("api/collect/audio/<str:signed>/", collect.AudioView.as_view()),
    path("api/collect/<str:kind>/", collect.ContributeView.as_view()),
    path("api/admin/collect/", collect.AdminCollectView.as_view()),
    path("api/admin/collect/export/", collect.ExportView.as_view()),
    path("api/admin/collect/<str:action>/", collect.AdminCollectView.as_view()),
    path("api/admin/impact/", impact.ImpactView.as_view()),
    path("api/ussd/simulate/", impact.UssdSimulateView.as_view()),
    path("api/ussd/<str:secret>/", ussd.gateway),
    path("api/", include(router.urls)),
]
if settings.DJANGO_ADMIN_SITE:
    urlpatterns.append(path("django-admin/", admin.site.urls))
