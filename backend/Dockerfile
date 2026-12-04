# Image de l'API NUNYA KIDS (pilote). Base PostgreSQL fournie par DATABASE_URL.
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DJANGO_DEBUG=0
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt gunicorn==23.0.0
COPY . .
RUN useradd --create-home nunya && chown -R nunya /app
USER nunya
EXPOSE 8000
# Les migrations sont appliquées au démarrage ; aucune donnée fictive n'est chargée en production.
CMD ["sh", "-c", "python manage.py migrate --noinput && python manage.py createcachetable && python manage.py collectstatic --noinput && gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 3 --threads 8"]
