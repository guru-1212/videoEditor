# AI Reel Studio — one container: web app + render worker + Python beat analyzer.
# Works on Hugging Face Spaces (Docker SDK, port 7860) and any other Docker host.
FROM node:22-bookworm-slim

# System FFmpeg (includes ffprobe) so we don't need the ~400 MB bundled static builds,
# plus Python and libsndfile for the librosa beat analyzer.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv python3-pip libsndfile1 ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# The "node" user has uid 1000, which is what Hugging Face Spaces runs containers as.
WORKDIR /app
RUN chown node:node /app
USER node

# Python analyzer environment
COPY --chown=node:node analyzer/requirements.txt analyzer/requirements.txt
RUN python3 -m venv analyzer/.venv \
 && analyzer/.venv/bin/pip install --no-cache-dir -r analyzer/requirements.txt

# Node dependencies, then the app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node . .
RUN npm run build

ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=7860 \
    DATA_DIR=/app/data \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    FFPROBE_PATH=/usr/bin/ffprobe \
    PYTHON_PATH=/app/analyzer/.venv/bin/python

RUN mkdir -p /app/data
EXPOSE 7860
CMD ["npm", "run", "start"]
