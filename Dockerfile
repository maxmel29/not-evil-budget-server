FROM python:3.15-slim
LABEL org.opencontainers.image.source="https://github.com/maxmel29/not-evil-budget-server" org.opencontainers.image.licenses="AGPL-3.0-only"
WORKDIR /srv
COPY server.py bank_csv.py LICENSE ./
COPY app ./app
# Starts as root only to prepare the data folder, then runs as PUID and PGID.
ENV BUDGET_DATA=/data BUDGET_PORT=8344 PUID=1000 PGID=1000 PYTHONUNBUFFERED=1
VOLUME /data
EXPOSE 8344
HEALTHCHECK --interval=60s --timeout=5s CMD ["python","-c","import urllib.request as u;u.urlopen('http://127.0.0.1:8344/healthz',timeout=4)"]
CMD ["python","server.py"]
