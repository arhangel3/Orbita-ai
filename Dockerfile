FROM python:3.12-slim

WORKDIR /app

COPY server.py .
COPY public ./public

ENV PORT=7860
ENV HOST=0.0.0.0

EXPOSE 7860

CMD ["python", "server.py"]
