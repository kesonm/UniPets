"""Local dog nose and cat nose/upper face detection and ORB extraction."""

import base64
import hashlib
import json
from pathlib import Path
import struct
import sys

import cv2
import numpy as np


# PCN2 header: magic and two big-endian feature counts (nose, upper face).
# Each region stores N (x, y) byte pairs followed by N 32-byte ORB rows.
HEADER = struct.Struct(">4sHH")
MAGIC = b"PCN2"
MIN_FEATURES = 40
MAX_FEATURES = 384


class Retake(Exception):
    pass


def detect_nose(image, model_path):
    height, width = image.shape[:2]
    size = 640
    scale = size / max(width, height)
    scaled_width, scaled_height = round(width * scale), round(height * scale)
    left, top = (size - scaled_width) // 2, (size - scaled_height) // 2
    padded = np.full((size, size, 3), 114, dtype=np.uint8)
    padded[top:top + scaled_height, left:left + scaled_width] = cv2.resize(
        image, (scaled_width, scaled_height), interpolation=cv2.INTER_AREA,
    )
    network = cv2.dnn.readNetFromONNX(model_path)
    network.setInput(cv2.dnn.blobFromImage(padded, 1 / 255, swapRB=True))
    output = network.forward()
    if output.ndim != 3 or output.shape[:2] != (1, 5) or not np.isfinite(output).all():
        raise ValueError("expected raw single-class YOLO output [1, 5, N]")

    boxes, scores = [], []
    for x, y, w, h, score in output[0].T:
        if score >= 0.65 and w > 0 and h > 0:
            boxes.append([float(x - w / 2), float(y - h / 2), float(w), float(h)])
            scores.append(float(score))
    if not boxes:
        raise Retake("nose")
    kept = np.asarray(cv2.dnn.NMSBoxes(boxes, scores, 0.64, 0.45)).reshape(-1)
    if len(kept) != 1:
        raise Retake("multiple" if len(kept) > 1 else "nose")

    x, y, w, h = boxes[int(kept[0])]
    x1, x2 = round((x - left) / scale), round((x + w - left) / scale)
    y1, y2 = round((y - top) / scale), round((y + h - top) / scale)
    if (x1 < 2 or y1 < 2 or x2 > width - 2 or y2 > height - 2
            or x2 - x1 < max(120, width * 0.22) or y2 - y1 < 80):
        raise Retake("crop")
    return image[y1:y2, x1:x2]


def detect_cat_regions(image, model_path):
    import onnxruntime as ort

    ort.disable_telemetry_events()
    height, width = image.shape[:2]
    cascade_path = Path(model_path).with_name("cat-face-cascade.xml")
    face_detector = cv2.CascadeClassifier(str(cascade_path))
    if face_detector.empty():
        raise ValueError("cat face detector is unavailable")

    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    scale = min(1.0, 800 / max(width, height))
    gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    faces = face_detector.detectMultiScale(cv2.equalizeHist(gray), scaleFactor=1.1,
                                           minNeighbors=5, minSize=(72, 72))
    if len(faces) == 0:
        raise Retake("cat_face")
    if len(faces) != 1:
        raise Retake("multiple")

    x, y, w, h = (int(round(value / scale)) for value in faces[0])
    margin = round(w * 0.16)
    left, top = max(0, x - margin), max(0, y - margin)
    right, bottom = min(width, x + w + margin), min(height, y + h + margin)
    face = image[top:bottom, left:right]
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    network = ort.InferenceSession(model_path, sess_options=options, providers=["CPUExecutionProvider"])
    tensor = cv2.dnn.blobFromImage(face, 1 / 255, (224, 224), swapRB=True)
    output = network.run(None, {network.get_inputs()[0].name: tensor})[0]
    if output.shape != (1, 18) or not np.isfinite(output).all():
        raise ValueError("expected 9 normalized cat facial landmarks")

    landmarks = output.reshape(9, 2) * [right - left, bottom - top] + [left, top]
    first_eye, second_eye = sorted(landmarks[:2], key=lambda point: point[0])
    nose = landmarks[2]
    eye_offset = second_eye - first_eye
    eye_distance = float(np.linalg.norm(eye_offset))
    if eye_distance < max(72, min(width, height) * 0.12):
        raise Retake("crop")

    eye_axis = eye_offset / eye_distance
    down_axis = np.array([-eye_axis[1], eye_axis[0]])
    nose_offset = (nose - (first_eye + second_eye) / 2) / eye_distance
    if (abs(eye_axis[1]) > 0.4 or abs(nose_offset @ eye_axis) > 0.34
            or not (0.18 < nose_offset @ down_axis < 0.95)):
        raise Retake("cat_face")

    half_width = eye_distance * 0.34
    x1, x2 = round(nose[0] - half_width), round(nose[0] + half_width)
    y1, y2 = round(nose[1] - eye_distance * 0.24), round(nose[1] + eye_distance * 0.27)
    if x1 < 2 or y1 < 2 or x2 > width - 2 or y2 > height - 2:
        raise Retake("crop")
    # Keep the original nose crop for the v1 digest and descriptors. Align
    # eyes to (56, 120) and (200, 120). Cut above the entire nose rectangle
    # *before* CLAHE or ORB, so even large descriptor patches cannot reuse it.
    axes = np.vstack((eye_axis, down_axis)) * (144 / eye_distance)
    offset = np.array([56, 120]) - axes @ first_eye
    corners = np.array([[x1, y1], [x2, y1]])
    cutoff = min(160, int(np.min(corners @ axes[1] + offset[1])) - 2)
    if cutoff < 144:
        raise Retake("cat_face")
    aligned = np.column_stack((axes, offset))
    bounds = np.array([[0, 0], [255, 0], [0, cutoff-1], [255, cutoff-1]])
    source = (bounds - offset) @ np.linalg.inv(axes).T
    if np.any(source < 1) or np.any(source >= [width - 1, height - 1]):
        raise Retake("crop")
    upper_face = cv2.warpAffine(image, aligned, (256, cutoff))
    return image[y1:y2, x1:x2], upper_face


def check_quality(region):
    low, high = np.percentile(region, (5, 95))
    if high < 48 or high - low < 22 or np.mean(region >= 248) > 0.12:
        raise Retake("exposure")
    if cv2.Laplacian(region, cv2.CV_64F).var() < 32:
        raise Retake("focus")


def extract_features(sample, mask=None):
    contrast = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(sample)
    orb = cv2.ORB_create(nfeatures=MAX_FEATURES, edgeThreshold=16, fastThreshold=10)
    keypoints, descriptors = orb.detectAndCompute(contrast, mask)
    if descriptors is None or len(descriptors) < MIN_FEATURES:
        raise Retake("focus")
    points = np.rint([key.pt for key in keypoints[:MAX_FEATURES]]).astype(np.uint8)
    return points, descriptors[:MAX_FEATURES]


def nasal_points(points, cat):
    # Exclude the fur around dog noses and the lower muzzle on cats. Retain
    # all original descriptors in the blob for compatibility with v1.
    x, y = points.T
    return (x >= 32) & (x < 224) & (y < (152 if cat else 176))


def extract_print(nose, upper_face=None):
    gray = cv2.cvtColor(nose, cv2.COLOR_BGR2GRAY)
    sample = cv2.resize(gray, (256, 256), interpolation=cv2.INTER_AREA)
    cat = upper_face is not None
    # Small cat noses become artificially smooth at 256px. Measure sharpness
    # closer to native resolution, away from fur and mouth edges.
    if cat:
        check_quality(cv2.resize(sample, (128, 128), interpolation=cv2.INTER_AREA)[5:76, 16:112])
    else:
        check_quality(sample[16:176, 32:224])
    points, descriptors = extract_features(sample)
    if np.count_nonzero(nasal_points(points, cat)) < MIN_FEATURES:
        raise Retake("focus")
    face_count, face_data = 0, b""
    if cat:
        face = cv2.cvtColor(upper_face, cv2.COLOR_BGR2GRAY)
        check_quality(face[32:144, 32:224])
        mask = np.zeros_like(face)
        cv2.ellipse(mask, (128, 110), (110, 94), 0, 0, 360, 255, -1)
        face_points, face_descriptors = extract_features(face, mask)
        if min(np.sum(face_points[:, 0] < 112), np.sum(face_points[:, 0] > 144)) < 12:
            raise Retake("cat_face")
        face_count = len(face_points)
        face_data = face_points.tobytes() + face_descriptors.tobytes()
    template = (HEADER.pack(MAGIC, len(points), face_count)
                + points.tobytes() + descriptors.tobytes() + face_data)
    return {
        "status": "ok",
        "digest": hashlib.sha256(sample.tobytes()).hexdigest(),
        "template": base64.b64encode(template).decode("ascii"),
    }


def main():
    cv2.setNumThreads(1)
    photo = cv2.imdecode(np.frombuffer(sys.stdin.buffer.read(), np.uint8), cv2.IMREAD_COLOR)
    if photo is None:
        raise Retake("focus")
    if len(sys.argv) > 2 and sys.argv[2] == "cat-landmarks":
        return extract_print(*detect_cat_regions(photo, sys.argv[1]))
    return extract_print(detect_nose(photo, sys.argv[1]))


if __name__ == "__main__":
    try:
        print(json.dumps(main()))
    except Retake as error:
        print(json.dumps({"status": "retake", "reason": str(error)}))
