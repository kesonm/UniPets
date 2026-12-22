"""Batch comparison of PCN2 probes against v2 or legacy v1 ORB templates."""

import base64
import json
import sys
from typing import NamedTuple, Optional

import cv2
import numpy as np

if __package__:
    from .scan import HEADER, MAGIC, MIN_FEATURES, MAX_FEATURES, nasal_points
else:
    from scan import HEADER, MAGIC, MIN_FEATURES, MAX_FEATURES, nasal_points


class Region(NamedTuple):
    points: Optional[np.ndarray]
    descriptors: np.ndarray


class Template(NamedTuple):
    nose: Region
    face: Optional[Region]


def decode_template(item, cat, *, probe=False):
    data = base64.b64decode(item["template"], validate=True)
    if item["version"] == "opencv-orb-v1" and not probe:
        if len(data) % 32 or not MIN_FEATURES <= len(data) // 32 <= MAX_FEATURES:
            raise ValueError("invalid legacy template")
        return Template(Region(None, np.frombuffer(data, np.uint8).reshape(-1, 32)), None)
    if item["version"] != "opencv-orb-v2" or len(data) < HEADER.size:
        raise ValueError("unsupported template")
    magic, nose_count, face_count = HEADER.unpack_from(data)
    if (magic != MAGIC or not MIN_FEATURES <= nose_count <= MAX_FEATURES
            or (cat and not MIN_FEATURES <= face_count <= MAX_FEATURES)
            or (not cat and face_count != 0)
            or len(data) != HEADER.size + 34 * (nose_count + face_count)):
        raise ValueError("invalid v2 template")

    def region(offset, count):
        points = np.frombuffer(data, np.uint8, 2 * count, offset).reshape(-1, 2)
        descriptors = np.frombuffer(data, np.uint8, 32 * count, offset + 2 * count).reshape(-1, 32)
        return Region(points, descriptors)

    nose = region(HEADER.size, nose_count)
    keep = nasal_points(nose.points, cat)
    if np.count_nonzero(keep) < MIN_FEATURES:
        raise ValueError("insufficient nasal features")
    face = region(HEADER.size + 34 * nose_count, face_count) if cat else None
    return Template(Region(nose.points[keep], nose.descriptors[keep]), face)


def distinctive_pairs(source, target):
    # A nearby second choice makes the match ambiguous on repetitive fur or skin.
    pairs = cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(source, target, k=2)
    return {first.queryIdx: first.trainIdx for first, second in pairs
            if first.distance <= 64 and first.distance < 0.82 * second.distance}


def spread(points, face):
    # Several scale levels of one tiny patch are not independent evidence.
    if cv2.contourArea(cv2.convexHull(points)) < 1000:
        return False
    if face:
        return np.sum(points[:, 0] < 112) >= 3 and np.sum(points[:, 0] > 144) >= 3
    return True


def inlier_count(source, target, face):
    transform, mask = cv2.estimateAffinePartial2D(
        source, target, method=cv2.RANSAC, ransacReprojThreshold=5, maxIters=300,
    )
    if transform is None:
        return 0
    scale = np.linalg.norm(transform[:, 0])
    angle = np.degrees(np.arctan2(transform[1, 0], transform[0, 0]))
    displacement = np.linalg.norm(transform @ [128, 128, 1] - [128, 128])
    if not 0.72 <= scale <= 1.39 or abs(angle) > 35 or displacement > 56:
        return 0
    keep = mask.ravel().astype(bool)
    if keep.sum() < 8 or not spread(source[keep], face) or not spread(target[keep], face):
        return 0
    return int(keep.sum())


def region_score(probe, candidate, *, face=False):
    forward = distinctive_pairs(probe.descriptors, candidate.descriptors)
    if len(forward) < 8:
        return 0.0
    reverse = distinctive_pairs(candidate.descriptors, probe.descriptors)
    pairs = [(i, j) for i, j in forward.items() if reverse.get(j) == i]
    if len(pairs) < 8:
        return 0.0
    source, target = zip(*pairs)
    points = probe.points[list(source)].astype(np.float32)
    if candidate.points is None:
        # v1 only has descriptors. Require more matches and spread on the probe.
        if not spread(points, False):
            return 0.0
        count, weight = len(pairs), 20
    else:
        count = inlier_count(points, candidate.points[list(target)].astype(np.float32), face)
        weight = 8
    if count < 8:
        return 0.0
    # A bounded evidence score, not a probability. At typical template sizes
    # ~8 consistent pairs give 0.5 and ~18 give 0.7. Penalize geometric outliers.
    size = max(len(probe.descriptors), len(candidate.descriptors))
    support = (count / (count + weight)) * (1 + weight / size)
    return support * (0.7 + 0.3 * count / len(pairs))


def score(probe, candidate):
    result = region_score(probe.nose, candidate.nose)
    if candidate.face is not None and result > 0:
        # A strong eye/forehead match cannot compensate for a missing nose
        # match, or vice versa. Only legacy candidates lack the face region.
        result = min(result, region_score(probe.face, candidate.face, face=True))
    return round(result, 5)


def compare(request):
    if request["species"] not in ("cat", "dog"):
        raise ValueError("unsupported species")
    cat = request["species"] == "cat"
    probes = [decode_template(item, cat, probe=True) for item in request["probes"]]
    candidates = [decode_template(item, cat) for item in request["candidates"]]
    return {"scores": [[score(a, b) for b in candidates] for a in probes]}


if __name__ == "__main__":
    cv2.setNumThreads(1)
    print(json.dumps(compare(json.load(sys.stdin)), allow_nan=False))
