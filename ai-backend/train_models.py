import os
import json
import time
import cv2
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from torchvision import datasets, transforms, models
from torch.utils.data import DataLoader
from skimage.feature import graycomatrix, graycoprops
from sklearn.svm import SVC
from sklearn.metrics import accuracy_score, precision_recall_fscore_support, confusion_matrix

CLASSES = ["arca", "keramik", "manuskrip"]
TRAIN_DIR = "dataset/train"
TEST_DIR = "dataset/test"
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")


def extract_handcrafted_features(image_path):
    img = cv2.imread(image_path)
    img = cv2.resize(img, (224, 224))
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    hist = cv2.calcHist([hsv], [0, 1, 2], None, [8, 8, 8], [0, 180, 0, 256, 0, 256])
    hist = cv2.normalize(hist, hist).flatten()

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    glcm = graycomatrix(gray, distances=[1], angles=[0], levels=256, symmetric=True, normed=True)
    contrast = graycoprops(glcm, "contrast")[0, 0]
    homogeneity = graycoprops(glcm, "homogeneity")[0, 0]
    energy = graycoprops(glcm, "energy")[0, 0]
    correlation = graycoprops(glcm, "correlation")[0, 0]

    return np.hstack([hist, [contrast, homogeneity, energy, correlation]])


def load_svm_split(split_dir):
    X, y = [], []
    for idx, cls_name in enumerate(CLASSES):
        cls_folder = os.path.join(split_dir, cls_name)
        for fname in sorted(os.listdir(cls_folder)):
            if fname.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
                fpath = os.path.join(cls_folder, fname)
                X.append(extract_handcrafted_features(fpath))
                y.append(idx)
    return np.array(X), np.array(y)


def run_svm_baseline():
    X_train, y_train = load_svm_split(TRAIN_DIR)
    X_test, y_test = load_svm_split(TEST_DIR)

    svm = SVC(kernel="rbf", C=10.0, probability=True, random_state=42)
    svm.fit(X_train, y_train)

    t_inf0 = time.time()
    y_pred = svm.predict(X_test)
    inf_time_ms = ((time.time() - t_inf0) / len(X_test)) * 1000

    acc = accuracy_score(y_test, y_pred)
    prec, rec, f1, _ = precision_recall_fscore_support(y_test, y_pred, average="macro", zero_division=0)
    cm = confusion_matrix(y_test, y_pred).tolist()

    return {
        "model": "SVM (Histogram HSV + GLCM)",
        "accuracy": round(float(acc), 4),
        "macro_precision": round(float(prec), 4),
        "macro_recall": round(float(rec), 4),
        "macro_f1": round(float(f1), 4),
        "avg_inference_ms": round(float(inf_time_ms), 3),
        "confusion_matrix": cm,
    }


def run_mobilenet(fine_tune=True, epochs=8):
    train_tf = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.RandomHorizontalFlip(),
        transforms.RandomRotation(15),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])
    test_tf = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])

    train_ds = datasets.ImageFolder(TRAIN_DIR, transform=train_tf)
    test_ds = datasets.ImageFolder(TEST_DIR, transform=test_tf)
    train_loader = DataLoader(train_ds, batch_size=8, shuffle=True)
    test_loader = DataLoader(test_ds, batch_size=8, shuffle=False)

    model = models.mobilenet_v2(weights=models.MobileNet_V2_Weights.DEFAULT)
    if not fine_tune:
        for param in model.features.parameters():
            param.requires_grad = False

    model.classifier[1] = nn.Linear(model.last_channel, len(CLASSES))
    model = model.to(DEVICE)

    criterion = nn.CrossEntropyLoss()
    optimizer = optim.Adam(filter(lambda p: p.requires_grad, model.parameters()), lr=1e-4 if fine_tune else 1e-3)

    for _ in range(epochs):
        model.train()
        for imgs, labels in train_loader:
            imgs, labels = imgs.to(DEVICE), labels.to(DEVICE)
            optimizer.zero_grad()
            loss = criterion(model(imgs), labels)
            loss.backward()
            optimizer.step()

    model.eval()
    y_true, y_pred = [], []
    t_inf0 = time.time()
    with torch.no_grad():
        for imgs, labels in test_loader:
            imgs = imgs.to(DEVICE)
            outputs = model(imgs)
            preds = torch.argmax(outputs, dim=1).cpu().numpy()
            y_pred.extend(preds)
            y_true.extend(labels.numpy())
    inf_time_ms = ((time.time() - t_inf0) / len(test_ds)) * 1000

    acc = accuracy_score(y_true, y_pred)
    prec, rec, f1, _ = precision_recall_fscore_support(y_true, y_pred, average="macro", zero_division=0)
    cm = confusion_matrix(y_true, y_pred).tolist()

    if fine_tune:
        torch.save({
            "model_state_dict": model.state_dict(),
            "classes": train_ds.classes,
        }, "model_museum.pth")

    return {
        "model": f"MobileNetV2 ({'Fine-Tuned' if fine_tune else 'Frozen Backbone'})",
        "accuracy": round(float(acc), 4),
        "macro_precision": round(float(prec), 4),
        "macro_recall": round(float(rec), 4),
        "macro_f1": round(float(f1), 4),
        "avg_inference_ms": round(float(inf_time_ms), 3),
        "confusion_matrix": cm,
    }


if __name__ == "__main__":
    print("1. Menjalankan Baseline SVM...")
    svm_res = run_svm_baseline()
    print("2. Menjalankan Eksperimen MobileNetV2 Frozen...")
    frozen_res = run_mobilenet(fine_tune=False, epochs=6)
    print("3. Menjalankan Model Utama MobileNetV2 Fine-Tuned...")
    finetuned_res = run_mobilenet(fine_tune=True, epochs=8)

    report = {
        "device": str(DEVICE),
        "classes": CLASSES,
        "results": [svm_res, frozen_res, finetuned_res],
    }
    with open("eval_report.json", "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    print("Selesai! Hasil tersimpan di eval_report.json dan checkpoint di model_museum.pth")