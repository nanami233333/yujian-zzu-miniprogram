FROM python:3.12-slim-trixie

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*

COPY . /app/

RUN python3 fetch_native.py

ENV HOST=0.0.0.0
ENV PORT=8080
EXPOSE 8080

CMD ["python3", "app.py"]
