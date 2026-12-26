FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DB_PATH=/data/live.db
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY krikbuzz/ krikbuzz/
COPY web/ web/
COPY scripts/ scripts/
RUN mkdir -p /data
EXPOSE 8000
CMD ["sh","-c","exec python -m uvicorn krikbuzz.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers ${WORKERS:-1}"]
