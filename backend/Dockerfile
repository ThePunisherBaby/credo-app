# Stage 1: Compile the immutable F# 8 Pricing & Security Kernel (`credo-core`)
FROM mcr.microsoft.com/dotnet/sdk:8.0-bookworm-slim AS fsharp-builder
WORKDIR /build/fsharp-core
COPY fsharp-core/ ./
RUN ARCH=$(uname -m) && \
    if [ "$ARCH" = "aarch64" ]; then RID="linux-arm64"; else RID="linux-x64"; fi && \
    dotnet publish CredoOne.Core.fsproj -c Release -r "$RID" \
      --self-contained true \
      -p:PublishSingleFile=true \
      -p:IncludeNativeLibrariesForSelfExtract=true \
      -p:DebugType=None \
      -p:DebugSymbols=false \
      -o /out

# Stage 2: Production Credo Node.js + F# Kernel + Local OpenCV/Tesseract/ONNX Biometric Runtime
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      curl ca-certificates ffmpeg python3 python3-pip \
      libglib2.0-0 libgomp1 \
      tesseract-ocr tesseract-ocr-spa tesseract-ocr-eng \
      tesseract-ocr-por tesseract-ocr-fra tesseract-ocr-ita && \
    rm -rf /var/lib/apt/lists/* && \
    pip3 install --no-cache-dir --break-system-packages \
      yt-dlp edge-tts numpy opencv-python-headless

WORKDIR /app

# Bake official OpenCV Zoo YuNet (face detector) + SFace (128-D face matcher) ONNX models locally
RUN mkdir -p /app/models && \
    curl -fsSL "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx" \
      -o /app/models/face_detection_yunet_2023mar.onnx && \
    curl -fsSL "https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx" \
      -o /app/models/face_recognition_sface_2021dec.onnx && \
    chmod 644 /app/models/*.onnx && \
    python3 -c "import cv2; d=cv2.FaceDetectorYN.create('/app/models/face_detection_yunet_2023mar.onnx','', (320,320)); r=cv2.FaceRecognizerSF.create('/app/models/face_recognition_sface_2021dec.onnx',''); print('OpenCV YuNet+SFace OK:', cv2.__version__)"

COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

COPY --from=fsharp-builder /out/credo-core /app/bin/credo-core
RUN chmod +x /app/bin/credo-core

COPY fsharp-core ./fsharp-core
COPY src ./src
COPY public ./public

ENV NODE_ENV=production
ENV PORT=8080
ENV CREDO_FSHARP_BIN=/app/bin/credo-core
ENV CREDO_VISION_MODELS_DIR=/app/models

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/health || exit 1

CMD ["node", "src/index.js"]
