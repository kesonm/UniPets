"""Run with the noseprint Python environment: python -B server/test/test_noseprint.py."""

import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest

import cv2
import numpy as np


ROOT = Path(__file__).resolve().parents[2]
WORKERS = ROOT / "server" / "noseprint"
LOCAL = ROOT / ".local" / "noseprint"
sys.path.insert(0, str(WORKERS))
import match
import scan


def texture(seed, height=256):
    noise = np.random.default_rng(seed).integers(0, 256, (height, 256), dtype=np.uint8)
    return cv2.cvtColor(cv2.GaussianBlur(noise, (5, 5), 0.9), cv2.COLOR_GRAY2BGR)


def rotate(image):
    h, w = image.shape[:2]
    transform = cv2.getRotationMatrix2D((w / 2, h / 2), 5, 1.04)
    return cv2.warpAffine(image, transform, (w, h))


def sample(nose, face=None):
    return dict(scan.extract_print(nose, face), version="opencv-orb-v2")


def encoded(data):
    return base64.b64encode(data).decode("ascii")


def scores(species, probes, candidates):
    request = dict(species=species, probes=probes, candidates=candidates)
    return match.compare(request)["scores"]


class NoseprintTests(unittest.TestCase):
    def test_legacy_digest_and_descriptors(self):
        nose = texture(0)[:192, :180]
        gray = cv2.cvtColor(nose, cv2.COLOR_BGR2GRAY)
        original = cv2.resize(gray, (256, 256), interpolation=cv2.INTER_AREA)
        contrast = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(original)
        orb = cv2.ORB_create(nfeatures=384, edgeThreshold=16, fastThreshold=10)
        _, descriptors = orb.detectAndCompute(contrast, None)
        legacy = dict(version="opencv-orb-v1", template=encoded(descriptors.tobytes()))
        for species, face in [("dog", None), ("cat", texture(4, 160))]:
            current = sample(nose, face)
            self.assertEqual(current["digest"], hashlib.sha256(original.tobytes()).hexdigest())
            blob = base64.b64decode(current["template"])
            magic, n, f = scan.HEADER.unpack_from(blob)
            self.assertEqual(magic, b"PCN2")
            self.assertEqual(len(blob), 8 + 34 * (n + f))
            self.assertLessEqual(len(blob), 60 * 1024)
            self.assertEqual(blob[8+2*n:8+34*n], descriptors.tobytes())
            self.assertGreaterEqual(scores(species, [current], [legacy])[0][0], 0.70)

    def test_batch_cli_preserves_probe_and_candidate_order(self):
        a, b = texture(1), texture(2)
        request = dict(species="dog", probes=[sample(rotate(a)), sample(b)],
                       candidates=[sample(b), sample(a), sample(texture(3))])
        output = subprocess.check_output([sys.executable, "-B", WORKERS / "match.py"],
                                         input=json.dumps(request).encode())
        matrix = np.array(json.loads(output)["scores"])
        self.assertTrue(np.all((0 <= matrix) & (matrix <= 1)))
        np.testing.assert_array_equal(matrix >= 0.70, [[False, True, False], [True, False, False]])
        self.assertTrue(np.all(matrix[matrix < 0.70] < 0.48))

    def test_cat_requires_both_regions(self):
        nose, face = texture(0), texture(20, 160)
        probe = sample(rotate(nose), rotate(face))
        candidates = [sample(nose, face), sample(nose, texture(30, 160)), sample(texture(10), face)]
        same, nose_only, face_only = scores("cat", [probe], candidates)[0]
        self.assertGreaterEqual(same, 0.70)
        self.assertLess(max(nose_only, face_only), 0.48)

    def test_identical_descriptors_with_inconsistent_geometry_are_rejected(self):
        item = sample(texture(4))
        data = bytearray(base64.b64decode(item["template"]))
        _, n, _ = scan.HEADER.unpack_from(data)
        points = np.frombuffer(data, np.uint8, n * 2, 8).reshape(-1, 2)
        np.random.default_rng(5).shuffle(points)
        shuffled = dict(item, template=encoded(data))
        self.assertLess(scores("dog", [item], [shuffled])[0][0], 0.48)

    def test_bad_templates_fail_closed(self):
        item = sample(texture(0))
        data = base64.b64decode(item["template"])
        with self.assertRaises(ValueError):
            match.decode_template(item, cat=True)
        with self.assertRaises(ValueError):
            match.decode_template(sample(texture(1), texture(2, 160)), cat=False)
        for broken in [data[:-1], data + b"x", b"bad!" + data[4:]]:
            with self.assertRaises(ValueError):
                scores("dog", [item], [dict(item, template=encoded(broken))])
        with self.assertRaises(ValueError):
            scores("dog", [dict(version="opencv-orb-v1", template=encoded(bytes(32 * 40)))], [item])

    def test_quality_is_checked_in_each_region(self):
        nose = texture(0)
        with self.assertRaisesRegex(scan.Retake, "exposure"):
            sample(nose, np.full((160, 256, 3), 255, np.uint8))
        nose[16:176, 32:224] = 0
        with self.assertRaisesRegex(scan.Retake, "exposure"):
            sample(nose)
        gradient = np.broadcast_to(np.arange(256, dtype=np.uint8)[None, :, None], (256, 256, 3))
        with self.assertRaisesRegex(scan.Retake, "focus"):
            sample(gradient)

    def test_optional_local_detector_fixtures(self):
        cases = [("dog", "dog-front.jpg", "dog-nose.onnx", "boxes"),
                 ("cat", "cat-ginger-small.jpg", "cat-face-landmarks.onnx", "cat-landmarks")]
        if not all((LOCAL / "verification" / name).is_file() and (LOCAL / "models" / model).is_file()
                   for _, name, model, _ in cases):
            self.skipTest("local verification photos and models unavailable")
        for species, name, model, detector in cases:
            photo = cv2.imread(str(LOCAL / "verification" / name))
            command = [sys.executable, "-B", WORKERS / "scan.py", LOCAL / "models" / model, detector]
            items = []
            for image in [photo, rotate(photo)]:
                raw = cv2.imencode(".png", image)[1].tobytes()
                result = json.loads(subprocess.check_output(command, input=raw))
                self.assertEqual(result["status"], "ok", (name, result.get("reason")))
                items.append(dict(result, version="opencv-orb-v2"))
            self.assertNotEqual(items[0]["digest"], items[1]["digest"])
            self.assertGreaterEqual(scores(species, items[:1], items[1:])[0][0], 0.70)


if __name__ == "__main__":
    unittest.main()
