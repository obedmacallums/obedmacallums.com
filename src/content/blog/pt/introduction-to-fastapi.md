---
author: Obed Macallums
pubDatetime: 2025-08-14T00:00:00Z
title: "Introdução ao FastAPI - o framework web moderno do Python"
featured: true
draft: false
tags:
  - Python
  - FastAPI
  - Web Development
  - API
  - Backend
description: "Uma introdução completa ao FastAPI, o framework web Python moderno e de alto desempenho para construir APIs com documentação automática e type hints."
translationOf: "introduction-to-fastapi"
sourceHash: "ab9a09106c36c8634903915e268ab3503500e156ec2c6a2fadca81f5b33958bd"
translatedAt: "2026-12-15T06:45:59.426Z"
---

FastAPI é um framework web moderno e rápido (de alto desempenho) para construir APIs com Python 3.7+ baseado nos type hints padrão do Python. Ele rapidamente se tornou uma das opções mais populares entre desenvolvedores Python na hora de construir APIs RESTful e microsserviços.

## Índice

## O que é o FastAPI?

FastAPI é um framework web moderno criado por Sebastián Ramirez que combina os melhores recursos dos frameworks Python existentes, aproveitando recursos modernos da linguagem, como type hints e async/await. Ele foi projetado para ser fácil de usar, rápido de programar e pronto para produção.

## Principais recursos

### Documentação automática da API

O FastAPI gera automaticamente documentação interativa da API usando OpenAPI (antigo Swagger) e já oferece de fábrica as interfaces Swagger UI e ReDoc.

### Segurança de tipos com type hints do Python

O suporte nativo a type hints do Python oferece validação automática de requisições, serialização e geração de documentação.

### Alto desempenho

É um dos frameworks Python mais rápidos disponíveis, comparável a NodeJS e Go, graças ao Starlette na parte web e ao Pydantic na parte de dados.

### Suporte a async

Suporte completo a programação assíncrona com a sintaxe async/await para lidar com requisições concorrentes de forma eficiente.

### Validação de dados

Validação automática de requisições e respostas usando models do Pydantic, reduzindo código repetitivo e garantindo a integridade dos dados.

## Por que escolher o FastAPI?

- **Experiência do desenvolvedor**: excelente suporte nos editores, com autocompletar e checagem de tipos
- **Baseado em padrões**: construído sobre padrões abertos como OpenAPI e JSON Schema
- **Pronto para produção**: usado por empresas como Microsoft, Netflix e Uber
- **Testes fáceis**: é simples escrever testes com pytest
- **Flexível**: pode ser usado tanto para APIs simples quanto para aplicações complexas

## Primeiros passos com o FastAPI

Para começar com o FastAPI, instale-o usando o pip:

```bash
pip install fastapi[all]
```

A opção `[all]` inclui todas as dependências opcionais. Para uma instalação mínima, use:

```bash
pip install fastapi uvicorn
```

## Construindo sua primeira API

Vamos criar uma aplicação FastAPI simples:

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

Execute a aplicação com:

```bash
uvicorn main:app --reload
```

Sua API estará disponível em `http://localhost:8000`, com documentação automática em `http://localhost:8000/docs`.

## Recursos avançados

### Injeção de dependências

O FastAPI oferece um poderoso sistema de injeção de dependências:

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

### Autenticação e segurança

Suporte nativo a vários métodos de autenticação:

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

### Tarefas em segundo plano

Execute tarefas em segundo plano sem bloquear a resposta:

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

### Middleware e CORS

Adicione middleware para preocupações transversais:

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

## Desempenho e benchmarks

O FastAPI aparece consistentemente entre os frameworks web Python de melhor desempenho:

- **Alta vazão**: capaz de lidar com milhares de requisições por segundo
- **Baixa latência**: overhead mínimo graças ao suporte a async e ao roteamento eficiente
- **Uso eficiente de memória**: consumo de memória otimizado em comparação com frameworks tradicionais

## Boas práticas

### Estrutura do projeto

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

### Tratamento de erros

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

### Configuração por ambiente

Desde o Pydantic v2, o gerenciamento de configurações fica no pacote separado `pydantic-settings` (`pip install pydantic-settings`):

```python
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env")

    app_name: str = "Awesome API"
    admin_email: str  # required: set ADMIN_EMAIL in the environment or .env
    items_per_user: int = 50

settings = Settings()
```

## Testando sua aplicação FastAPI

O FastAPI torna os testes simples com o cliente de testes integrado:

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

## Conclusão

O FastAPI representa uma evolução significativa no desenvolvimento web com Python, combinando recursos modernos da linguagem com excelente desempenho e uma ótima experiência para o desenvolvedor. A geração automática de documentação, a segurança de tipos e o suporte a async fazem dele uma excelente escolha para construir APIs robustas.

Seja para construir uma API REST simples, um microsserviço complexo ou uma aplicação web completa, o FastAPI oferece as ferramentas e o desempenho de que você precisa. Seu ecossistema em crescimento e sua comunidade ativa garantem que ele continuará sendo uma das principais escolhas para desenvolvimento web com Python.

A ênfase do framework em padrões, segurança de tipos e produtividade do desenvolvedor o torna especialmente adequado para o desenvolvimento de aplicações modernas, em que abordagens API-first e arquiteturas de microsserviços estão se tornando a norma. Com o FastAPI, os desenvolvedores podem construir aplicações de alta qualidade, fáceis de manter e performáticas, com muito menos código repetitivo do que nos frameworks tradicionais.
