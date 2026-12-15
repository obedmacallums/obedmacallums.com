---
author: "Obed Macallums"
pubDatetime: 2026-04-22T10:00:00Z
title: "Introducción a Django REST Framework: cómo construir APIs modernas en Python"
featured: false
draft: false
tags:
  - python
  - django
  - django-rest-framework
  - api
  - rest
  - backend
  - web-development
description: "Aprende a construir APIs REST potentes y listas para producción con Django REST Framework. Cubre serializers, vistas, autenticación, permisos, paginación y buenas prácticas."
translationOf: "introduction-to-django-rest-framework"
sourceHash: "0b05ca4e3a6b86ae7743131c20b97e59fe9a5034a93f3c4295fc2af117e0eada"
translatedAt: "2026-12-15T12:59:33.696Z"
---

**Django REST Framework (DRF)** es el estándar de facto para construir APIs REST en Django. Toma todo lo que ya te encanta de Django —el ORM, el admin, la seguridad por defecto— y le suma un kit de herramientas potente y completo para diseñar APIs. En este artículo vamos a pasar de cero a una API funcional, cubriendo serializers, vistas, autenticación, permisos, paginación y las buenas prácticas que separan un proyecto de juguete de un servicio listo para producción.

## Tabla de contenidos

## ¿Qué es Django REST Framework?

**Django REST Framework** es un paquete de terceros construido sobre Django que ofrece una forma flexible y expresiva de construir APIs web. Aunque Django por sí solo puede devolver respuestas JSON, DRF abstrae las partes repetitivas —parsing, validación, serialización, negociación de contenido, autenticación— para que puedas concentrarte en la lógica de tu dominio.

Algunas de las razones por las que DRF se ha convertido en la opción predeterminada en el ecosistema de Django:

- **API navegable**: una interfaz HTML generada automáticamente que te permite explorar los endpoints desde el navegador.
- **Serializers**: una forma declarativa de convertir tipos de datos complejos (como querysets) a JSON y viceversa, con validación integrada.
- **Vistas genéricas y ViewSets**: endpoints CRUD en un puñado de líneas.
- **Autenticación y permisos** listos para usar, con backends intercambiables.
- **Soporte de primera clase para paginación, filtrado, throttling y versionado.**
- Un enorme ecosistema de extensiones (JWT, OpenAPI, routers anidados, etc.).

## Requisitos previos

Antes de empezar, deberías sentirte cómodo con:

- Python 3.10+
- Los fundamentos de Django (modelos, URLs, vistas). Si esto es nuevo para ti, primero lee [Introducción a Django](/posts/introduction-to-django-python-web-framework/).
- Una comprensión básica de HTTP y de los principios REST.

## Instalación y configuración del proyecto

Empieza creando un entorno virtual e instalando Django y DRF:

```bash
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

pip install django djangorestframework
```

Ahora crea un nuevo proyecto de Django y una app para alojar nuestra API:

```bash
django-admin startproject config .
python manage.py startapp books
```

Registra tanto `rest_framework` como la nueva app en `config/settings.py`:

```python
# config/settings.py
INSTALLED_APPS = [
    # ... default apps
    "rest_framework",
    "books",
]
```

Ejecuta las migraciones iniciales para asegurarte de que todo esté conectado:

```bash
python manage.py migrate
```

## Definir un modelo

Modelemos un recurso `Book` sencillo. Agrega lo siguiente a `books/models.py`:

```python
# books/models.py
from django.db import models


class Book(models.Model):
    title = models.CharField(max_length=200)
    author = models.CharField(max_length=100)
    published_year = models.PositiveIntegerField()
    isbn = models.CharField(max_length=13, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.title} ({self.author})"
```

Crea y aplica la migración:

```bash
python manage.py makemigrations
python manage.py migrate
```

## Serializers: el corazón de DRF

Un **serializer** traduce entre objetos complejos de Python (como instancias de modelos de Django) y tipos de datos primitivos que se pueden renderizar como JSON. También se encarga de validar los datos entrantes.

La clase base más común es `ModelSerializer`, que inspecciona el modelo para generar los campos automáticamente:

```python
# books/serializers.py
from rest_framework import serializers
from .models import Book


class BookSerializer(serializers.ModelSerializer):
    class Meta:
        model = Book
        fields = ["id", "title", "author", "published_year", "isbn", "created_at"]
        read_only_fields = ["id", "created_at"]
```

### Validación personalizada

A menudo necesitas reglas específicas del dominio. DRF ofrece validación a nivel de campo y a nivel de objeto:

```python
class BookSerializer(serializers.ModelSerializer):
    class Meta:
        model = Book
        fields = ["id", "title", "author", "published_year", "isbn", "created_at"]

    def validate_isbn(self, value: str) -> str:
        if len(value) not in (10, 13):
            raise serializers.ValidationError("ISBN must be 10 or 13 characters.")
        return value

    def validate(self, data: dict) -> dict:
        if data["published_year"] > 2026:
            raise serializers.ValidationError("published_year cannot be in the future.")
        return data
```

## Vistas y ViewSets

DRF ofrece varias capas de abstracción para escribir vistas. De la más baja a la más alta:

1. **`APIView`**: estilo petición/respuesta, similar a las vistas basadas en clases de Django.
2. **Vistas genéricas** (`ListCreateAPIView`, `RetrieveUpdateDestroyAPIView`, etc.): CRUD sobre un queryset y un serializer.
3. **ViewSets**: agrupan acciones relacionadas (list, create, retrieve, update, destroy) en una sola clase que se conecta a un router.

Para un recurso CRUD típico, un `ModelViewSet` es el camino más corto:

```python
# books/views.py
from rest_framework import viewsets
from .models import Book
from .serializers import BookSerializer


class BookViewSet(viewsets.ModelViewSet):
    queryset = Book.objects.all()
    serializer_class = BookSerializer
```

Esa sola clase expone `GET /books/`, `POST /books/`, `GET /books/{id}/`, `PUT /books/{id}/`, `PATCH /books/{id}/` y `DELETE /books/{id}/`.

## Routers y configuración de URLs

Los routers conectan los ViewSets con las URLs automáticamente:

```python
# books/urls.py
from rest_framework.routers import DefaultRouter
from .views import BookViewSet

router = DefaultRouter()
router.register(r"books", BookViewSet, basename="book")

urlpatterns = router.urls
```

Luego incluye las URLs de la app en el proyecto:

```python
# config/urls.py
from django.contrib import admin
from django.urls import path, include

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("books.urls")),
]
```

Inicia el servidor de desarrollo y tendrás una API completamente navegable en `http://127.0.0.1:8000/api/books/`:

```bash
python manage.py runserver
```

## Autenticación

DRF soporta varios esquemas de autenticación. Los más comunes en producción son **Token Authentication** y **JWT**.

### Token Authentication

Habilita la autenticación por token de forma global en la configuración:

```python
# config/settings.py
INSTALLED_APPS += ["rest_framework.authtoken"]

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.TokenAuthentication",
        "rest_framework.authentication.SessionAuthentication",
    ],
}
```

Ejecuta `python manage.py migrate` para crear la tabla de tokens. Después puedes exponer un endpoint para obtener tokens:

```python
# config/urls.py
from rest_framework.authtoken.views import obtain_auth_token

urlpatterns += [
    path("api/auth/token/", obtain_auth_token),
]
```

Los clientes envían el token en el encabezado `Authorization`:

```http
Authorization: Token 9944b09199c62bcf9418ad846dd0e4bbdfc6ee4b
```

### Autenticación con JWT

Para APIs sin estado y escalables, normalmente se prefiere JWT. El paquete `djangorestframework-simplejwt` es el estándar de la comunidad:

```bash
pip install djangorestframework-simplejwt
```

```python
# config/settings.py
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
}
```

```python
# config/urls.py
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

urlpatterns += [
    path("api/auth/jwt/", TokenObtainPairView.as_view()),
    path("api/auth/jwt/refresh/", TokenRefreshView.as_view()),
]
```

## Permisos

La autenticación responde _¿quién eres?_; los permisos responden _¿qué tienes permitido hacer?_. DRF incluye clases comunes:

- `AllowAny`
- `IsAuthenticated`
- `IsAdminUser`
- `IsAuthenticatedOrReadOnly`
- `DjangoModelPermissions` (se integra con el sistema de permisos incorporado de Django)

Define un valor predeterminado global y sobrescríbelo por vista cuando sea necesario:

```python
# config/settings.py
REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
}
```

```python
# books/views.py
from rest_framework.permissions import IsAuthenticatedOrReadOnly


class BookViewSet(viewsets.ModelViewSet):
    queryset = Book.objects.all()
    serializer_class = BookSerializer
    permission_classes = [IsAuthenticatedOrReadOnly]
```

Para reglas más granulares (por ejemplo, que solo el dueño pueda editar), escribe un permiso personalizado:

```python
from rest_framework import permissions


class IsOwnerOrReadOnly(permissions.BasePermission):
    def has_object_permission(self, request, view, obj) -> bool:
        if request.method in permissions.SAFE_METHODS:
            return True
        return obj.owner == request.user
```

## Paginación, filtrado y búsqueda

Las APIs en producción casi siempre necesitan paginación. Habilítala de forma global:

```python
# config/settings.py
REST_FRAMEWORK = {
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
}
```

Para filtrado y búsqueda, instala y configura `django-filter`:

```bash
pip install django-filter
```

```python
# config/settings.py
INSTALLED_APPS += ["django_filters"]

REST_FRAMEWORK = {
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
}
```

```python
# books/views.py
class BookViewSet(viewsets.ModelViewSet):
    queryset = Book.objects.all()
    serializer_class = BookSerializer
    filterset_fields = ["author", "published_year"]
    search_fields = ["title", "author"]
    ordering_fields = ["published_year", "created_at"]
```

Ahora los clientes pueden consultar endpoints como `/api/books/?author=Tolkien&search=ring&ordering=-published_year`.

## Probar tu API

DRF ofrece un `APIClient` que hace que escribir pruebas sea sencillo:

```python
# books/tests.py
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase
from rest_framework import status
from .models import Book


class BookAPITests(APITestCase):
    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="reader", password="secret123"
        )
        self.client.force_authenticate(user=self.user)

    def test_create_book(self) -> None:
        payload = {
            "title": "The Hobbit",
            "author": "J.R.R. Tolkien",
            "published_year": 1937,
            "isbn": "9780547928227",
        }
        response = self.client.post("/api/books/", payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Book.objects.count(), 1)
```

Ejecuta la suite de pruebas con:

```bash
python manage.py test
```

## Buenas prácticas

Algunos hábitos que rinden frutos a medida que tu API crece:

- **Versiona tu API desde el primer día** (`/api/v1/books/`). Los cambios incompatibles son inevitables.
- **Mantén los serializers delgados**: mueve la lógica de negocio a servicios o a métodos del modelo.
- **Usa `select_related` y `prefetch_related`** en tus querysets para evitar consultas N+1.
- **Documenta con OpenAPI**: herramientas como [`drf-spectacular`](https://drf-spectacular.readthedocs.io/) generan documentación interactiva automáticamente.
- **Aplica throttling a los endpoints públicos** para prevenir abusos (`DEFAULT_THROTTLE_CLASSES`).
- **Nunca devuelvas instancias de modelos de Django directamente**; pasa siempre por un serializer.
- **Separa los serializers de lectura y de escritura** cuando sus estructuras difieran.
- **Escribe pruebas de integración**, no solo pruebas unitarias —la conexión entre URL, vista, serializer y permiso es donde se esconden la mayoría de los bugs.

## Cuándo usar DRF (y cuándo no)

DRF es una excelente opción cuando:

- Ya tienes una base de código en Django y quieres exponer partes de ella como API.
- Necesitas un admin, un ORM y una API en el mismo proyecto.
- Valoras la convención sobre la configuración y un ecosistema rico.

Puede ser excesivo si:

- Solo necesitas un servicio pequeño con un par de endpoints —un microframework como FastAPI o Flask puede ser más ligero. Consulta [FastAPI vs Django](/posts/fastapi-vs-django-api-comparison/) para una comparación más profunda.
- Tu carga de trabajo es fuertemente asíncrona y orientada a streaming; el soporte asíncrono de DRF ha mejorado, pero sigue siendo menos maduro que el de FastAPI.

## Conclusión

**Django REST Framework** sigue siendo la forma más productiva de construir APIs REST en el ecosistema de Python. Agrega serialización, validación, autenticación, permisos y paginación sobre las sólidas bases de Django, y escala desde proyectos de fin de semana hasta servicios que manejan millones de peticiones. Empieza con `ModelViewSet` y los routers para avanzar rápido, y luego recurre a permisos, filtros y throttles personalizados a medida que tu API madure. Combínalo con `drf-spectacular` para la documentación y `djangorestframework-simplejwt` para la autenticación sin estado, y tendrás un stack que te servirá bien durante años.
