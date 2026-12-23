from bisect import bisect_left
from dataclasses import dataclass, field
from itertools import accumulate, pairwise
from math import asin, cos, radians, sin, sqrt

METERS_PER_MILE = 1609.344


def distance_meters(first, second):
    lat1, lat2 = radians(first[0]), radians(second[0])
    delta_lon = radians(second[1] - first[1])
    fraction = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin(delta_lon / 2) ** 2
    return 12_742_000 * asin(sqrt(min(1, fraction)))


@dataclass
class Section:
    points: list
    meters: float
    seconds: float
    cumulative: list = field(init=False, repr=False)

    def __post_init__(self):
        self.cumulative = [0, *accumulate(distance_meters(a, b) for a, b in pairwise(self.points))]
        if len(self.points) < 2 or self.cumulative[-1] <= 0 or self.meters <= 0 or self.seconds <= 0:
            raise ValueError("Route section must contain a traversable geometry.")

    def interpolate(self, fraction):
        target = fraction * self.cumulative[-1]
        if target <= 0:
            return self.points[0]
        if target >= self.cumulative[-1]:
            return self.points[-1]
        index = bisect_left(self.cumulative, target)
        left, right = self.cumulative[index - 1], self.cumulative[index]
        ratio = (target - left) / (right - left)
        start, end = self.points[index - 1], self.points[index]
        longitude_delta = (end[1] - start[1] + 180) % 360 - 180
        longitude = (start[1] + longitude_delta * ratio + 180) % 360 - 180
        return start[0] + (end[0] - start[0]) * ratio, longitude


@dataclass
class Route:
    id: str
    name: str
    sections: list
    notices: list = field(default_factory=list)

    @property
    def distance_miles(self):
        return sum(section.meters for section in self.sections) / METERS_PER_MILE

    @property
    def duration_seconds(self):
        return sum(section.seconds for section in self.sections)

    @property
    def geometry(self):
        points = []
        for section in self.sections:
            start = 1 if points and points[-1] == section.points[0] else 0
            points.extend(section.points[start:])
        return points

    def checkpoints(self, interval_miles):
        distance = self.distance_miles
        miles = [*range(0, int(distance) + 1, interval_miles)]
        if distance - miles[-1] > 1e-8:
            miles.append(distance)

        section_index = 0
        section_start_meters = 0
        section_start_seconds = 0
        section = self.sections[0]
        for mile in miles:
            meters = mile * METERS_PER_MILE
            while (meters > section_start_meters + section.meters
                   and section_index < len(self.sections) - 1):
                section_index += 1
                section_start_meters += section.meters
                section_start_seconds += section.seconds
                section = self.sections[section_index]
            fraction = min(1, (meters - section_start_meters) / section.meters)
            yield mile, section.interpolate(fraction), section_start_seconds + fraction * section.seconds
