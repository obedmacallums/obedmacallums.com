---
author: "Obed Macallums"
pubDatetime: 2026-04-22T10:00:00Z
title: "Introdução ao Django REST Framework: Construindo APIs Modernas em Python"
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
description: "Aprenda a construir APIs REST poderosas e prontas para produção com o Django REST Framework. Aborda serializers, views, autenticação, permissões, paginação e boas práticas."
translationOf: "introduction-to-django-rest-framework"
sourceHash: "0b05ca4e3a6b86ae7743131c20b97e59fe9a5034a93f3c4295fc2af117e0eada"
translatedAt: "2026-12-15T12:59:33.696Z"
---

O **Django REST Framework (DRF)** é o padrão de fato para construir APIs REST em Django. Ele pega tudo o que você já adora no Django —o ORM, o admin, as configurações de segurança por padrão— e adiciona um kit de ferramentas poderoso e completo para projetar APIs. Neste post vamos do zero a uma API funcionando, passando por serializers, views, autenticação, permissões, paginação e as boas práticas que separam um projeto de brinquedo de um serviço pronto para produção.

## Índice

## O que é o Django REST Framework?

O **Django REST Framework** é um pacote de terceiros construído sobre o Django que oferece uma forma flexível e expressiva de criar APIs Web. Embora o próprio Django consiga servir respostas JSON, o DRF abstrai as partes repetitivas —parsing, validação, serialização, negociação de conteúdo, autenticação— para que você possa se concentrar na lógica do seu domínio.

Alguns dos motivos pelos quais o DRF se tornou a escolha padrão no ecossistema Django:

- **Browsable API**: uma interface HTML gerada automaticamente que permite explorar os endpoints pelo navegador.
- **Serializers**: uma forma declarativa de converter tipos de dados complexos (como querysets) em JSON e vice-versa, com validação embutida.
- **Generic views e ViewSets**: endpoints CRUD em poucas linhas.
- **Autenticação e permissões** prontas para uso, com backends plugáveis.
- **Suporte de primeira classe a paginação, filtragem, throttling e versionamento.**
- Um enorme ecossistema de extensões (JWT, OpenAPI, routers aninhados etc.).

## Pré-requisitos

Antes de começar, você deve estar familiarizado com:

- Python 3.10+
- Fundamentos de Django (models, URLs, views). Se isso for novidade, leia primeiro a [Introdução ao Django](/posts/introduction-to-django-python-web-framework/).
- Uma compreensão básica de HTTP e dos princípios REST.

## Instalação e Configuração do Projeto

Comece criando um ambiente virtual e instalando o Django e o DRF:

```bash
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

pip install django djangorestframework
```

Agora crie um novo projeto Django e um app para abrigar nossa API:

```bash
django-admin startproject config .
python manage.py startapp books
```

Registre tanto o `rest_framework` quanto o novo app em `config/settings.py`:

```python
# config/settings.py
INSTALLED_APPS = [
    # ... default apps
    "rest_framework",
    "books",
]
```

Execute as migrations iniciais para garantir que tudo está conectado:

```bash
python manage.py migrate
```

## Definindo um Model

Vamos modelar um recurso simples `Book`. Adicione o seguinte em `books/models.py`:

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

Crie e aplique a migration:

```bash
python manage.py makemigrations
python manage.py migrate
```

## Serializers: O Coração do DRF

Um **serializer** faz a tradução entre objetos Python complexos (como instâncias de models do Django) e tipos de dados primitivos que podem ser renderizados como JSON. Ele também cuida da validação dos dados recebidos.

A classe base mais comum é a `ModelSerializer`, que inspeciona o model para gerar os campos automaticamente:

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

### Validação Personalizada

Muitas vezes você precisa de regras específicas do domínio. O DRF oferece validação em nível de campo e em nível de objeto:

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

## Views e ViewSets

O DRF oferece várias camadas de abstração para escrever views. Da mais baixa para a mais alta:

1. **`APIView`**: estilo request/response, semelhante às class-based views do Django.
2. **Generic views** (`ListCreateAPIView`, `RetrieveUpdateDestroyAPIView` etc.): CRUD sobre um queryset e um serializer.
3. **ViewSets**: agrupam ações relacionadas (list, create, retrieve, update, destroy) em uma única classe que se conecta a um router.

Para um recurso CRUD típico, um `ModelViewSet` é o caminho mais curto:

```python
# books/views.py
from rest_framework import viewsets
from .models import Book
from .serializers import BookSerializer


class BookViewSet(viewsets.ModelViewSet):
    queryset = Book.objects.all()
    serializer_class = BookSerializer
```

Essa única classe expõe `GET /books/`, `POST /books/`, `GET /books/{id}/`, `PUT /books/{id}/`, `PATCH /books/{id}/` e `DELETE /books/{id}/`.

## Routers e Configuração de URLs

Os routers conectam os ViewSets às URLs automaticamente:

```python
# books/urls.py
from rest_framework.routers import DefaultRouter
from .views import BookViewSet

router = DefaultRouter()
router.register(r"books", BookViewSet, basename="book")

urlpatterns = router.urls
```

Em seguida, inclua as URLs do app no projeto:

```python
# config/urls.py
from django.contrib import admin
from django.urls import path, include

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("books.urls")),
]
```

Inicie o servidor de desenvolvimento e você terá uma API totalmente navegável em `http://127.0.0.1:8000/api/books/`:

```bash
python manage.py runserver
```

## Autenticação

O DRF suporta vários esquemas de autenticação. Os mais comuns em produção são **Token Authentication** e **JWT**.

### Token Authentication

Ative a autenticação por token globalmente nas configurações:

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

Execute `python manage.py migrate` para criar a tabela de tokens. Depois, você pode expor um endpoint para obter tokens:

```python
# config/urls.py
from rest_framework.authtoken.views import obtain_auth_token

urlpatterns += [
    path("api/auth/token/", obtain_auth_token),
]
```

Os clientes enviam o token no header `Authorization`:

```http
Authorization: Token 9944b09199c62bcf9418ad846dd0e4bbdfc6ee4b
```

### Autenticação JWT

Para APIs stateless e escaláveis, o JWT costuma ser a opção preferida. O pacote `djangorestframework-simplejwt` é o padrão da comunidade:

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

## Permissões

A autenticação responde _quem é você?_; as permissões respondem _o que você tem permissão para fazer?_. O DRF já vem com classes comuns:

- `AllowAny`
- `IsAuthenticated`
- `IsAdminUser`
- `IsAuthenticatedOrReadOnly`
- `DjangoModelPermissions` (integra-se ao sistema de permissões nativo do Django)

Defina um padrão global e sobrescreva por view quando necessário:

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

Para regras mais granulares (por exemplo, só o dono pode editar), escreva uma permissão personalizada:

```python
from rest_framework import permissions


class IsOwnerOrReadOnly(permissions.BasePermission):
    def has_object_permission(self, request, view, obj) -> bool:
        if request.method in permissions.SAFE_METHODS:
            return True
        return obj.owner == request.user
```

## Paginação, Filtragem e Busca

APIs de produção quase sempre precisam de paginação. Ative-a globalmente:

```python
# config/settings.py
REST_FRAMEWORK = {
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
}
```

Para filtragem e busca, instale e configure o `django-filter`:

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

Agora os clientes podem acessar endpoints como `/api/books/?author=Tolkien&search=ring&ordering=-published_year`.

## Testando sua API

O DRF fornece um `APIClient` que torna a escrita de testes simples:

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

Execute a suíte de testes com:

```bash
python manage.py test
```

## Boas Práticas

Alguns hábitos que trazem retorno à medida que sua API cresce:

- **Versione sua API desde o primeiro dia** (`/api/v1/books/`). Mudanças incompatíveis são inevitáveis.
- **Mantenha os serializers enxutos**: mova a lógica de negócio para services ou métodos dos models.
- **Use `select_related` e `prefetch_related`** nos seus querysets para evitar consultas N+1.
- **Documente com OpenAPI**: ferramentas como [`drf-spectacular`](https://drf-spectacular.readthedocs.io/) geram documentação interativa automaticamente.
- **Aplique throttling aos endpoints públicos** para evitar abusos (`DEFAULT_THROTTLE_CLASSES`).
- **Nunca retorne instâncias de models do Django diretamente**; sempre passe por um serializer.
- **Separe serializers de leitura e de escrita** quando os formatos divergirem.
- **Escreva testes de integração**, não apenas testes unitários —a conexão entre URL, view, serializer e permissão é onde a maioria dos bugs se esconde.

## Quando Usar o DRF (e Quando Não Usar)

O DRF é uma excelente escolha quando:

- Você já tem uma base de código Django e quer expor partes dela como API.
- Você precisa de um admin, um ORM e uma API no mesmo projeto.
- Você valoriza convenção em vez de configuração e um ecossistema rico.

Ele pode ser exagero se:

- Você só precisa de um serviço minúsculo com alguns poucos endpoints —um microframework como FastAPI ou Flask pode ser mais leve. Veja [FastAPI vs Django](/posts/fastapi-vs-django-api-comparison/) para uma comparação mais aprofundada.
- Sua carga de trabalho é fortemente assíncrona e orientada a streaming; o suporte assíncrono do DRF melhorou, mas ainda é menos maduro que o do FastAPI.

## Conclusão

O **Django REST Framework** continua sendo a forma mais produtiva de construir APIs REST no ecossistema Python. Ele adiciona serialização, validação, autenticação, permissões e paginação sobre as bases sólidas do Django, e escala de projetos de fim de semana a serviços que lidam com milhões de requisições. Comece com `ModelViewSet` e routers para avançar rapidamente e, depois, recorra a permissões personalizadas, filtros e throttles à medida que sua API amadurece. Combine-o com `drf-spectacular` para documentação e `djangorestframework-simplejwt` para autenticação stateless, e você terá uma stack que vai te atender bem por anos.
