from django.conf import settings
from django.http import FileResponse, HttpResponse
from django.urls import path
from django.views.decorators.http import require_safe

from routing.views import LocationSearchView, PlanView


@require_safe
def index(request):
    try:
        return FileResponse((settings.FRONTEND_DIST / "index.html").open("rb"), content_type="text/html")
    except FileNotFoundError:
        return HttpResponse("Start the Vite dev server or build the frontend first.", status=503)


urlpatterns = [
    path("", index),
    path("api/plan/", PlanView.as_view()),
    path("api/locations/", LocationSearchView.as_view()),
]
