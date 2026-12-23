from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from .planner import plan_trip
from .providers import PlanningError, search_locations


class DepartureField(serializers.DateTimeField):
    def to_internal_value(self, value):
        if isinstance(value, str) and not value.endswith(("Z", "z")) and (
            len(value) < 6 or value[-6] not in "+-" or value[-3] != ":"
        ):
            self.fail("invalid", format="ISO 8601 with a UTC offset")
        return super().to_internal_value(value)


class PlanInput(serializers.Serializer):
    origin = serializers.CharField(max_length=200)
    destination = serializers.CharField(max_length=200)
    origin_id = serializers.CharField(max_length=512, required=False, allow_null=True)
    destination_id = serializers.CharField(max_length=512, required=False, allow_null=True)
    departure = DepartureField()
    load_lb = serializers.IntegerField(min_value=0, max_value=200_000)
    interval_miles = serializers.ChoiceField(choices=(10, 25, 50), default=25)

    def validate(self, data):
        now = timezone.now()
        origin_id, destination_id = data.get("origin_id"), data.get("destination_id")
        same_selection = origin_id and origin_id == destination_id
        same_text = not (origin_id or destination_id) and data["origin"].casefold() == data["destination"].casefold()
        if same_selection or same_text:
            raise serializers.ValidationError({"destination": "Enter a different destination."})
        departure = data["departure"]
        if not now - timedelta(minutes=5) <= departure <= now + timedelta(days=7):
            raise serializers.ValidationError({"departure": "Choose a departure within the next seven days."})
        return data


class LivePlanThrottle(AnonRateThrottle):
    scope = "live_plans"

    def allow_request(self, request, view):
        if not (settings.HERE_API_KEY and settings.VISUAL_CROSSING_API_KEY):
            return True
        return super().allow_request(request, view)


class PlanView(APIView):
    throttle_classes = [LivePlanThrottle]

    def post(self, request):
        serializer = PlanInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            plan = plan_trip(**serializer.validated_data)
        except PlanningError as error:
            return Response({"detail": str(error)}, status=error.status)
        return Response(plan)


class LocationSearchInput(serializers.Serializer):
    q = serializers.CharField(min_length=3, max_length=200)


class LocationSearchThrottle(AnonRateThrottle):
    scope = "location_suggestions"


class LocationSearchView(APIView):
    throttle_classes = [LocationSearchThrottle]

    def get(self, request):
        serializer = LocationSearchInput(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        if not settings.HERE_API_KEY:
            return Response({"detail": "Configure a HERE API key to use location suggestions."}, status=503)
        try:
            suggestions = search_locations(serializer.validated_data["q"])
        except PlanningError as error:
            return Response({"detail": str(error)}, status=error.status)
        return Response({"suggestions": suggestions}, headers={"Cache-Control": "private, no-store"})
