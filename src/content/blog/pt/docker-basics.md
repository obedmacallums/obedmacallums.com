---
title: "Entendendo o básico do Docker: um guia completo"
author: Obed Macallums
pubDatetime: 2025-02-01T10:00:00Z
description: "Um guia completo sobre os fundamentos do Docker, com exemplos práticos e boas práticas para conteinerizar aplicações."
tags:
  - docker
  - containerization
  - devops
  - development
featured: true
draft: false
translationOf: "docker-basics"
sourceHash: "8934ba2a38a94f7b690a5c2c696df5123b7172e54e6deb52f3af091fdbaa9ddf"
translatedAt: "2026-12-15T06:45:59.426Z"
---

O Docker simplifica o deploy de aplicações ao conteinerizar ambientes. Este guia aborda os conceitos e comandos básicos do Docker.

## Índice

## Introdução

O Docker revolucionou a forma como fazemos deploy e executamos aplicações. Com o uso de contêineres, ele resolve o velho problema do "na minha máquina funciona", empacotando as aplicações e suas dependências em unidades padronizadas para desenvolvimento e deploy.

## Conceitos-chave

### Contêineres vs. máquinas virtuais

Diferente das VMs tradicionais, que incluem um sistema operacional completo, os contêineres compartilham o kernel do sistema operacional do host e isolam os processos das aplicações entre si. Isso torna os contêineres:

- Mais leves e rápidos para iniciar
- Mais eficientes no uso de recursos
- Mais fáceis de distribuir

Veja uma comparação visual:

```ascii
Traditional VM:
┌─────────────┐ ┌─────────────┐
│    App 1    │ │    App 2    │
├─────────────┤ ├─────────────┤
│     OS 1    │ │     OS 2    │
├─────────────┤ ├─────────────┤
│  Hypervisor │ │  Hypervisor │
└─────────────┘ └─────────────┘

Containers:
┌────────┐ ┌────────┐ ┌────────┐
│ App 1  │ │ App 2  │ │ App 3  │
├────────┴─┴────────┴─┴────────┤
│         Docker Engine        │
├──────────────────────────────┤
│         Host OS              │
└──────────────────────────────┘
```

### Imagens Docker

Imagens são templates somente leitura que contêm:

- Código da aplicação
- Ambiente de execução
- Ferramentas do sistema
- Bibliotecas
- Configurações

## Criando seu primeiro Dockerfile

Um Dockerfile é um script de instruções para construir uma imagem Docker.

```dockerfile
# Example Dockerfile for a Node.js application
FROM node:16-alpine

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy application code
COPY . .

# Expose port
EXPOSE 3000

# Start command
CMD ["npm", "start"]
```

## Comandos essenciais do Docker

### Gerenciamento de imagens

```bash
# Pull an image
docker pull nginx:latest

# List images
docker images

# Build an image from Dockerfile
docker build -t myapp:1.0 .

# Remove an image
docker rmi nginx:latest
```

### Operações com contêineres

```bash
# Run a container
docker run -d \
  --name my-nginx \
  -p 8080:80 \
  -v $(pwd)/content:/usr/share/nginx/html \
  nginx:latest

# List running containers
docker ps

# List all containers (including stopped)
docker ps -a

# Stop a container
docker stop my-nginx

# Remove a container
docker rm my-nginx
```

## Docker Compose

Para aplicações com vários contêineres, o Docker Compose é seu melhor amigo. Veja um exemplo:

```yaml
version: '3'
services:
  web:
    build: .
    ports:
      - "3000:3000"
    depends_on:
      - db
  db:
    image: mongo:latest
    volumes:
      - mongodb_data:/data/db

volumes:
  mongodb_data:
```

## Exemplo prático: executando uma aplicação web

Vamos criar uma aplicação web simples com Node.js e MongoDB:

1. Crie a estrutura da aplicação:

    ```bash
    mkdir docker-demo
    cd docker-demo
    ```

2. Crie um package.json:

    ```json
    {
    "name": "docker-demo",
    "version": "1.0.0",
    "dependencies": {
        "express": "^4.17.1",
        "mongoose": "^6.0.0"
    }
    }
    ```

3. Crie o Dockerfile:

    ```dockerfile
    FROM node:16-alpine
    WORKDIR /app
    COPY package*.json ./
    RUN npm install
    COPY . .
    EXPOSE 3000
    CMD ["node", "app.js"]
    ```

4. Crie o docker-compose.yml:

    ```yaml
    version: '3'
    services:
    web:
        build: .
        ports:
        - "3000:3000"
        environment:
        - MONGODB_URI=mongodb://db:27017/myapp
    db:
        image: mongo:latest
        volumes:
        - mongodb_data:/data/db

    volumes:
    mongodb_data:
    ```

5. Execute a aplicação:

    ```bash
    docker-compose up
    ```

## Boas práticas

1. **Use imagens base oficiais**: comece seus Dockerfiles com imagens oficiais do Docker Hub para garantir segurança e confiabilidade.
2. **Minimize a quantidade de camadas**: reduza o número de camadas da sua imagem Docker combinando comandos, o que diminui o tamanho da imagem e acelera o build.
3. **Builds multi-stage para produção**: use builds multi-stage para manter suas imagens de produção enxutas, separando as dependências de build das dependências de execução.
4. **Use .dockerignore**: exclua arquivos e diretórios desnecessários da sua imagem Docker usando um arquivo `.dockerignore`, reduzindo o tamanho da imagem e o tempo de build.
5. **Nunca armazene segredos em imagens**: evite colocar informações sensíveis, como senhas ou chaves de API, diretamente no seu Dockerfile. Use variáveis de ambiente ou Docker secrets.

Exemplo de um build multi-stage:

```dockerfile
# Build stage
FROM node:16-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

# Production stage
FROM node:16-alpine
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY package*.json ./
RUN npm install --production
EXPOSE 3000
CMD ["npm", "start"]
```

## Solução de problemas

Comandos comuns para depuração:

```bash
# View container logs
docker logs <container-id>

# Execute commands in container
docker exec -it <container-id> /bin/sh

# Inspect container details
docker inspect <container-id>

# View container resource usage
docker stats
```

## Conclusão

O Docker se tornou uma ferramenta essencial nos fluxos de trabalho de desenvolvimento modernos. Dominando esses fundamentos, você estará no caminho certo para conteinerizar suas aplicações de forma eficaz. Lembre-se de:

- Começar com contêineres simples
- Usar o Docker Compose para aplicações complexas
- Seguir as boas práticas
- Ter sempre a segurança em mente

Para continuar aprendendo, explore:

- Redes no Docker
- Volumes no Docker
- Orquestração de contêineres (Kubernetes)
- CI/CD com Docker

## Recursos

- [Documentação oficial do Docker](https://docs.docker.com/)
- [Docker Hub](https://hub.docker.com/)
- [Documentação do Docker Compose](https://docs.docker.com/compose/)
