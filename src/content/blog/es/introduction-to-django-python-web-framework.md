---
author: "Obed Macallums"
title: "Introducción a Django: el potente framework web de Python"
pubDatetime: 2025-09-12T10:00:00Z
featured: false
draft: false
tags:
  - python
  - django
  - web-development
  - framework
  - backend
description: "Aprende los fundamentos de Django, desde la configuración hasta la construcción de tu primera aplicación web con el framework web más popular de Python."
translationOf: "introduction-to-django-python-web-framework"
sourceHash: "cb2c2f81bb326cb5518e5c15ca94d9f3a8c8c3c143f25c02a18f60df7f279922"
translatedAt: "2026-12-15T06:45:59.426Z"
---

Django es un framework web de Python de alto nivel que fomenta el desarrollo rápido y un diseño limpio y pragmático. Creado por desarrolladores experimentados, Django se encarga de gran parte de las complicaciones del desarrollo web, para que puedas concentrarte en escribir tu aplicación sin necesidad de reinventar la rueda.

## Tabla de contenidos

## ¿Qué es Django?

Django es un framework web libre y de código abierto escrito en Python. Sigue el patrón arquitectónico Modelo-Vista-Plantilla (MVT, por sus siglas en inglés) y enfatiza el principio DRY (Don't Repeat Yourself, "no te repitas"). Django se desarrolló originalmente para gestionar sitios orientados a noticias del periódico Lawrence Journal-World, pero desde entonces ha evolucionado hasta convertirse en uno de los frameworks web más populares del ecosistema de Python.

## Características clave de Django

### 1. Interfaz de administración
Django incluye una interfaz de administración integrada que se genera automáticamente a partir de tus modelos. Esta funcionalidad te permite gestionar los datos de tu aplicación sin escribir código adicional.

### 2. Mapeo objeto-relacional (ORM)
El ORM de Django te permite interactuar con tu base de datos usando código Python en lugar de SQL. Admite múltiples backends de bases de datos, incluidos PostgreSQL, MySQL, SQLite y Oracle.

### 3. Enrutamiento de URLs
Django usa un diseño de URLs limpio y elegante que hace que tus URLs sean amigables tanto para los usuarios como para el SEO.

### 4. Motor de plantillas
El sistema de plantillas de Django separa el diseño del código Python, lo que permite que diseñadores y desarrolladores trabajen de forma independiente.

### 5. Funcionalidades de seguridad
Django incluye protección contra muchas amenazas de seguridad comunes, como la inyección SQL, el cross-site scripting, el cross-site request forgery y el clickjacking.

## Instalar Django

Antes de instalar Django, asegúrate de tener Python instalado en tu sistema. Django requiere Python 3.8 o superior.

### Requisitos previos

Primero, asegúrate de tener la versión más reciente de pip:

```bash
# Update pip to the latest version
python -m pip install --upgrade pip
```

### Paso 1: crear un entorno virtual

Los entornos virtuales son esenciales para el desarrollo con Django, ya que aíslan las dependencias de tu proyecto y evitan conflictos entre distintos proyectos.

```bash
# Create a virtual environment (replace 'myproject' with your project name)
python -m venv myproject_env
```

### Paso 2: activar el entorno virtual

```bash
# On Windows
myproject_env\Scripts\activate

# On macOS/Linux
source myproject_env/bin/activate
```

Sabrás que el entorno virtual está activo cuando veas `(myproject_env)` en tu línea de comandos.

### Paso 3: instalar Django

Con tu entorno virtual activado, instala Django:

```bash
pip install django
```

### Paso 4: verificar la instalación

Confirma que Django se instaló correctamente:

```bash
django-admin --version
```

Esto debería mostrar el número de versión de Django (por ejemplo, 5.0.1).

### ¿Por qué usar entornos virtuales?

- **Aislamiento de dependencias**: evita conflictos de paquetes entre proyectos
- **Gestión de versiones**: distintos proyectos pueden usar distintas versiones de Django
- **Desarrollo limpio**: mantiene limpia tu instalación global de Python
- **Reproducibilidad**: es fácil recrear entornos en distintas computadoras usando `requirements.txt`

## Crear tu primer proyecto Django

### 1. Iniciar un nuevo proyecto

```bash
django-admin startproject myproject
cd myproject
```

Esto crea un nuevo proyecto Django con la siguiente estructura:

```
myproject/
    manage.py
    myproject/
        __init__.py
        settings.py
        urls.py
        wsgi.py
        asgi.py
```

### 2. Ejecutar el servidor de desarrollo

```bash
python manage.py runserver
```

Visita `http://127.0.0.1:8000/` en tu navegador para ver la página de bienvenida de Django.

## Estructura de un proyecto Django

### Archivos clave explicados

- **manage.py**: una utilidad de línea de comandos para tareas administrativas
- **settings.py**: la configuración de tu proyecto Django
- **urls.py**: las declaraciones de URLs de tu proyecto (enrutamiento de URLs)
- **wsgi.py**: punto de entrada para servidores web compatibles con WSGI
- **asgi.py**: punto de entrada para servidores web compatibles con ASGI

## Crear tu primera app de Django

Los proyectos Django se componen de múltiples apps. Una app es una aplicación web que hace algo específico.

```bash
python manage.py startapp blog
```

Esto crea una nueva app con la siguiente estructura:

```
blog/
    __init__.py
    admin.py
    apps.py
    migrations/
        __init__.py
    models.py
    tests.py
    views.py
```

### Registrar tu app

Agrega tu nueva app a `INSTALLED_APPS` en `settings.py`:

```python
INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'blog',  # Add your app here
]
```

## Modelos de Django

Los modelos definen la estructura de tu base de datos. Este es un modelo simple de blog:

```python
# blog/models.py
from django.db import models
from django.contrib.auth.models import User

class Post(models.Model):
    title = models.CharField(max_length=200)
    slug = models.SlugField(unique=True)
    author = models.ForeignKey(User, on_delete=models.CASCADE)
    content = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    published = models.BooleanField(default=False)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return self.title
```

### Crear y ejecutar migraciones

```bash
# Create migration files
python manage.py makemigrations

# Apply migrations to the database
python manage.py migrate
```

## Vistas de Django

Las vistas manejan la lógica de tu aplicación web. Estos son ejemplos de vistas basadas en funciones y de vistas basadas en clases:

### Vista basada en funciones

```python
# blog/views.py
from django.shortcuts import render, get_object_or_404
from .models import Post

def post_list(request):
    posts = Post.objects.filter(published=True)
    return render(request, 'blog/post_list.html', {'posts': posts})

def post_detail(request, slug):
    post = get_object_or_404(Post, slug=slug, published=True)
    return render(request, 'blog/post_detail.html', {'post': post})
```

### Vista basada en clases

```python
# blog/views.py
from django.views.generic import ListView, DetailView
from .models import Post

class PostListView(ListView):
    model = Post
    template_name = 'blog/post_list.html'
    context_object_name = 'posts'
    queryset = Post.objects.filter(published=True)
    paginate_by = 10

class PostDetailView(DetailView):
    model = Post
    template_name = 'blog/post_detail.html'
    context_object_name = 'post'
```

## Configuración de URLs

### URLs de la app

Crea un archivo `urls.py` en el directorio de tu app:

```python
# blog/urls.py
from django.urls import path
from . import views

app_name = 'blog'
urlpatterns = [
    path('', views.PostListView.as_view(), name='post_list'),
    path('<slug:slug>/', views.PostDetailView.as_view(), name='post_detail'),
]
```

### URLs del proyecto

Incluye las URLs de tu app en el proyecto principal:

```python
# myproject/urls.py
from django.contrib import admin
from django.urls import path, include

urlpatterns = [
    path('admin/', admin.site.urls),
    path('blog/', include('blog.urls')),
    path('', include('blog.urls')),  # Make blog the homepage
]
```

## Plantillas de Django

Las plantillas definen cómo se presentan tus datos. Crea una estructura de directorios para las plantillas:

```
blog/
    templates/
        blog/
            base.html
            post_list.html
            post_detail.html
```

### Plantilla base

```html
<!-- blog/templates/blog/base.html -->
<!DOCTYPE html>
<html>
<head>
    <title>{% block title %}My Blog{% endblock %}</title>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body>
    <header>
        <h1><a href="{% url 'blog:post_list' %}">My Blog</a></h1>
    </header>
    <main>
        {% block content %}
        {% endblock %}
    </main>
</body>
</html>
```

### Plantilla de la lista de posts

```html
<!-- blog/templates/blog/post_list.html -->
{% extends 'blog/base.html' %}

{% block title %}Blog Posts{% endblock %}

{% block content %}
    <h2>Latest Posts</h2>
    {% for post in posts %}
        <article>
            <h3><a href="{% url 'blog:post_detail' post.slug %}">{{ post.title }}</a></h3>
            <p>By {{ post.author }} on {{ post.created_at|date:"F d, Y" }}</p>
            <p>{{ post.content|truncatewords:50 }}</p>
        </article>
    {% empty %}
        <p>No posts yet.</p>
    {% endfor %}
{% endblock %}
```

## Admin de Django

La interfaz de administración de Django es una de sus funcionalidades más destacadas. Para usarla:

### 1. Crear un superusuario

```bash
python manage.py createsuperuser
```

### 2. Registrar tus modelos

```python
# blog/admin.py
from django.contrib import admin
from .models import Post

@admin.register(Post)
class PostAdmin(admin.ModelAdmin):
    list_display = ('title', 'author', 'created_at', 'published')
    list_filter = ('published', 'created_at', 'author')
    search_fields = ('title', 'content')
    prepopulated_fields = {'slug': ('title',)}
    date_hierarchy = 'created_at'
```

### 3. Acceder al admin

Visita `http://127.0.0.1:8000/admin/` e inicia sesión con las credenciales de tu superusuario.

## Formularios de Django

Los formularios se encargan de validar y renderizar la entrada del usuario:

```python
# blog/forms.py
from django import forms
from .models import Post

class PostForm(forms.ModelForm):
    class Meta:
        model = Post
        fields = ['title', 'slug', 'content', 'published']
        widgets = {
            'content': forms.Textarea(attrs={'rows': 10}),
        }

    def clean_slug(self):
        slug = self.cleaned_data['slug']
        if Post.objects.filter(slug=slug).exclude(pk=self.instance.pk).exists():
            raise forms.ValidationError('A post with this slug already exists.')
        return slug
```

## Buenas prácticas

### 1. Usa entornos virtuales
Usa siempre entornos virtuales para gestionar las dependencias de tu proyecto.

### 2. Variables de entorno
Usa variables de entorno para las configuraciones sensibles, como las claves secretas y las credenciales de la base de datos.

### 3. Migraciones de base de datos
Crea y ejecuta siempre las migraciones cuando cambies tus modelos.

### 4. Archivos estáticos
Configura correctamente los archivos estáticos para el despliegue en producción.

### 5. Seguridad
Mantén Django actualizado y sigue las buenas prácticas de seguridad, especialmente al desplegar en producción.

## Comandos comunes de Django

```bash
# Create a new project
django-admin startproject projectname

# Create a new app
python manage.py startapp appname

# Create migrations
python manage.py makemigrations

# Run migrations
python manage.py migrate

# Create superuser
python manage.py createsuperuser

# Run development server
python manage.py runserver

# Django shell
python manage.py shell

# Collect static files (for production)
python manage.py collectstatic
```

## Conclusión

Django es un framework web potente y con "baterías incluidas" que puede ayudarte a construir aplicaciones web robustas rápidamente. Su énfasis en el desarrollo rápido, la seguridad y la escalabilidad lo convierte en una excelente opción tanto para principiantes como para desarrolladores experimentados.

Puntos clave:
- Django sigue el patrón MVT (Modelo-Vista-Plantilla)
- El ORM hace que las interacciones con la base de datos sean pythónicas
- La interfaz de administración integrada ahorra tiempo de desarrollo
- Documentación extensa y una comunidad activa
- Excelente para prototipado rápido y aplicaciones en producción

A medida que sigas aprendiendo Django, explora temas como Django REST Framework para APIs, las vistas basadas en clases, el middleware, el caché y las estrategias de despliegue. La documentación de Django es completa y está bien escrita, lo que la convierte en un excelente recurso para profundizar tus conocimientos.

¡Empieza a construir tu primer proyecto Django hoy y verás rápidamente por qué es uno de los frameworks web más populares del ecosistema de Python!
