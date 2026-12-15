---
author: Obed Macallums
pubDatetime: 2025-08-14T00:00:00Z
title: "Introducción a FastAPI - Framework web moderno para Python"
featured: true
draft: false
tags:
  - Python
  - FastAPI
  - Web Development
  - API
  - Backend
description: "Una introducción completa a FastAPI, el framework web moderno y de alto rendimiento para Python que permite construir APIs con documentación automática y type hints."
translationOf: "introduction-to-fastapi"
sourceHash: "ab9a09106c36c8634903915e268ab3503500e156ec2c6a2fadca81f5b33958bd"
translatedAt: "2026-12-15T06:45:59.426Z"
---

FastAPI es un framework web moderno y rápido (de alto rendimiento) para construir APIs con Python 3.7+ basado en los type hints estándar de Python. Rápidamente se ha convertido en una de las opciones más populares entre los desarrolladores de Python para construir APIs RESTful y microservicios.

## Tabla de contenidos

## ¿Qué es FastAPI?

FastAPI es un framework web moderno creado por Sebastián Ramirez que combina las mejores características de los frameworks de Python existentes y aprovecha funcionalidades modernas de Python como los type hints y async/await. Está diseñado para ser fácil de usar, rápido de programar y listo para producción.

## Características principales

### Documentación automática de la API

FastAPI genera automáticamente documentación interactiva de la API usando OpenAPI (antes Swagger) y ofrece de fábrica las interfaces Swagger UI y ReDoc.

### Seguridad de tipos con los type hints de Python

El soporte integrado para los type hints de Python proporciona validación automática de solicitudes, serialización y generación de documentación.

### Alto rendimiento

Es uno de los frameworks de Python más rápidos disponibles, comparable con NodeJS y Go, gracias a Starlette para la parte web y a Pydantic para la parte de datos.

### Soporte asíncrono

Soporte completo para programación asíncrona con la sintaxis async/await, para manejar solicitudes concurrentes de forma eficiente.

### Validación de datos

Validación automática de solicitudes y respuestas mediante modelos de Pydantic, lo que reduce el código repetitivo y garantiza la integridad de los datos.

## ¿Por qué elegir FastAPI?

- **Experiencia de desarrollo**: excelente soporte en editores, con autocompletado y verificación de tipos
- **Basado en estándares**: construido sobre estándares abiertos como OpenAPI y JSON Schema
- **Listo para producción**: lo usan empresas como Microsoft, Netflix y Uber
- **Pruebas sencillas**: es fácil escribir pruebas con pytest
- **Flexible**: sirve tanto para APIs simples como para aplicaciones complejas

## Primeros pasos con FastAPI

Para empezar con FastAPI, instálenlo con pip:

```bash
pip install fastapi[all]
```

La opción `[all]` incluye todas las dependencias opcionales. Para una instalación mínima, usen:

```bash
pip install fastapi uvicorn
```

## Construyendo su primera API

Creemos una aplicación sencilla con FastAPI:

```python
from fastapi import FastAPI
from pydantic import BaseModel
from typing import Optional

# Create FastAPI instance
app = FastAPI(title="My First API", version="1.0.0")

# Pydantic model for request/response
class Item(BaseModel):
    name: str
    description: Optional[str] = None
    price: float
    tax: Optional[float] = None

# Root endpoint
@app.get("/")
async def read_root():
    return {"message": "Welcome to FastAPI!"}

# GET endpoint with path parameter
@app.get("/items/{item_id}")
async def read_item(item_id: int, q: Optional[str] = None):
    return {"item_id": item_id, "q": q}

# POST endpoint with request body
@app.post("/items/")
async def create_item(item: Item):
    return {"item": item, "message": "Item created successfully"}

# PUT endpoint for updating items
@app.put("/items/{item_id}")
async def update_item(item_id: int, item: Item):
    return {"item_id": item_id, "item": item}
```

Ejecuten la aplicación con:

```bash
uvicorn main:app --reload
```

Su API estará disponible en `http://localhost:8000`, con documentación automática en `http://localhost:8000/docs`.

## Funcionalidades avanzadas

### Inyección de dependencias

FastAPI ofrece un potente sistema de inyección de dependencias:

<!-- code-check: skip -->

```python
from fastapi import Depends, HTTPException

def get_db():
    # Database connection logic
    db = connect_to_database()
    try:
        yield db
    finally:
        db.close()

@app.get("/users/{user_id}")
async def get_user(user_id: int, db = Depends(get_db)):
    user = db.get_user(user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user
```

### Autenticación y seguridad

Soporte integrado para diversos métodos de autenticación:

<!-- code-check: skip -->

```python
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

security = HTTPBearer()

async def verify_token(credentials: HTTPAuthorizationCredentials = Depends(security)):
    token = credentials.credentials
    # Token verification logic here
    if not verify_jwt_token(token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return token

@app.get("/protected")
async def protected_route(token: str = Depends(verify_token)):
    return {"message": "This is a protected route", "token": token}
```

### Tareas en segundo plano

Ejecuten tareas en segundo plano sin bloquear la respuesta:

```python
from fastapi import BackgroundTasks

def send_notification(email: str, message: str):
    # Send notification logic
    print(f"Sending notification to {email}: {message}")

@app.post("/send-notification/")
async def send_notification_endpoint(
    email: str,
    background_tasks: BackgroundTasks
):
    background_tasks.add_task(send_notification, email, "Welcome!")
    return {"message": "Notification sent in background"}
```

### Middleware y CORS

Agreguen middleware para aspectos transversales:

```python
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://mywebsite.com"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

## Rendimiento y benchmarks

FastAPI se ubica constantemente entre los frameworks web de Python con mejor rendimiento:

- **Alto throughput**: capaz de manejar miles de solicitudes por segundo
- **Baja latencia**: sobrecarga mínima gracias al soporte asíncrono y a un enrutamiento eficiente
- **Uso eficiente de memoria**: consumo de memoria optimizado en comparación con frameworks tradicionales

## Buenas prácticas

### Estructura del proyecto

```
my_fastapi_app/
├── app/
│   ├── __init__.py
│   ├── main.py
│   ├── dependencies.py
│   ├── routers/
│   │   ├── __init__.py
│   │   ├── items.py
│   │   └── users.py
│   ├── models/
│   │   ├── __init__.py
│   │   └── item.py
│   └── core/
│       ├── __init__.py
│       └── config.py
├── tests/
│   ├── __init__.py
│   └── test_main.py
└── requirements.txt
```

### Manejo de errores

```python
from fastapi import HTTPException
from fastapi.responses import JSONResponse

@app.exception_handler(ValueError)
async def value_error_handler(request, exc):
    return JSONResponse(
        status_code=400,
        content={"message": f"Invalid value: {str(exc)}"}
    )
```

### Configuración del entorno

Desde Pydantic v2, la gestión de configuración vive en el paquete independiente `pydantic-settings` (`pip install pydantic-settings`):

```python
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env")

    app_name: str = "Awesome API"
    admin_email: str  # required: set ADMIN_EMAIL in the environment or .env
    items_per_user: int = 50

settings = Settings()
```

## Probando su aplicación FastAPI

FastAPI facilita las pruebas con su cliente de pruebas integrado:

```python
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_read_main():
    response = client.get("/")
    assert response.status_code == 200
    assert response.json() == {"message": "Welcome to FastAPI!"}

def test_create_item():
    response = client.post(
        "/items/",
        json={"name": "Test Item", "price": 10.5}
    )
    assert response.status_code == 200
    assert response.json()["item"]["name"] == "Test Item"
```

## Conclusión

FastAPI representa una evolución significativa en el desarrollo web con Python, ya que combina funcionalidades modernas del lenguaje con un excelente rendimiento y una gran experiencia de desarrollo. Su generación automática de documentación, su seguridad de tipos y su soporte asíncrono lo convierten en una excelente opción para construir APIs robustas.

Ya sea que estén construyendo una API REST sencilla, un microservicio complejo o una aplicación web completa, FastAPI les ofrece las herramientas y el rendimiento que necesitan. Su ecosistema en crecimiento y su comunidad activa garantizan que seguirá siendo una opción líder para el desarrollo web con Python.

El énfasis del framework en los estándares, la seguridad de tipos y la productividad de los desarrolladores lo hace especialmente adecuado para el desarrollo de aplicaciones modernas, donde los enfoques API-first y las arquitecturas de microservicios se están volviendo la norma. Al aprovechar FastAPI, los desarrolladores pueden construir aplicaciones de alta calidad, mantenibles y de buen rendimiento con mucho menos código repetitivo que con los frameworks tradicionales.
