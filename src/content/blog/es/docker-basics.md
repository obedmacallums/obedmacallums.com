---
title: "Entendiendo los fundamentos de Docker: una guía completa"
author: Obed Macallums
pubDatetime: 2025-02-01T10:00:00Z
description: "Una guía completa de los fundamentos de Docker, con ejemplos prácticos y buenas prácticas para contenerizar aplicaciones."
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

Docker simplifica el despliegue de aplicaciones al contenerizar los entornos. Esta guía cubre los conceptos y comandos básicos de Docker.

## Tabla de contenidos

## Introducción

Docker ha revolucionado la forma en que desplegamos y ejecutamos aplicaciones. Mediante el uso de contenedores, resuelve el viejo problema de "en mi máquina funciona" al empaquetar las aplicaciones y sus dependencias en unidades estandarizadas para el desarrollo y el despliegue.

## Conceptos clave

### Contenedores vs. máquinas virtuales

A diferencia de las máquinas virtuales tradicionales, que incluyen un sistema operativo completo, los contenedores comparten el kernel del sistema operativo del host y aíslan entre sí los procesos de las aplicaciones. Esto hace que los contenedores sean:

- Más ligeros y rápidos de iniciar
- Más eficientes en el uso de recursos
- Más fáciles de distribuir

Aquí tienen una comparación visual:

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

### Imágenes de Docker

Las imágenes son plantillas de solo lectura que contienen:

- Código de la aplicación
- Entorno de ejecución
- Herramientas del sistema
- Bibliotecas
- Configuraciones

## Creando su primer Dockerfile

Un Dockerfile es un script de instrucciones para construir una imagen de Docker.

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

## Comandos esenciales de Docker

### Gestión de imágenes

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

### Operaciones con contenedores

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

Para aplicaciones con múltiples contenedores, Docker Compose es su aliado. Aquí tienen un ejemplo:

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

## Ejemplo práctico: ejecutando una aplicación web

Creemos una aplicación web sencilla con Node.js y MongoDB:

1. Creen la estructura de la aplicación:

    ```bash
    mkdir docker-demo
    cd docker-demo
    ```

2. Creen un package.json:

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

3. Creen el Dockerfile:

    ```dockerfile
    FROM node:16-alpine
    WORKDIR /app
    COPY package*.json ./
    RUN npm install
    COPY . .
    EXPOSE 3000
    CMD ["node", "app.js"]
    ```

4. Creen docker-compose.yml:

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

5. Ejecuten la aplicación:

    ```bash
    docker-compose up
    ```

## Buenas prácticas

1. **Usen imágenes base oficiales**: comiencen sus Dockerfiles con imágenes oficiales de Docker Hub para garantizar seguridad y confiabilidad.
2. **Minimicen la cantidad de capas**: reduzcan el número de capas de su imagen de Docker combinando comandos para disminuir el tamaño de la imagen y mejorar la velocidad de construcción.
3. **Builds multietapa para producción**: usen builds multietapa para mantener ligeras sus imágenes de producción, separando las dependencias de tiempo de compilación de las dependencias de tiempo de ejecución.
4. **Usen .dockerignore**: excluyan archivos y directorios innecesarios de su imagen de Docker mediante un archivo `.dockerignore` para reducir el tamaño de la imagen y el tiempo de construcción.
5. **Nunca almacenen secretos en las imágenes**: eviten guardar información sensible, como contraseñas o claves de API, directamente en su Dockerfile. En su lugar, usen variables de entorno o Docker secrets.

Ejemplo de un build multietapa:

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

## Solución de problemas

Comandos comunes para depuración:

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

## Conclusión

Docker se ha convertido en una herramienta esencial en los flujos de trabajo de desarrollo modernos. Al dominar estos fundamentos, van por buen camino para contenerizar sus aplicaciones de manera eficaz. Recuerden:

- Comenzar con contenedores sencillos
- Usar Docker Compose para aplicaciones complejas
- Seguir las buenas prácticas
- Tener en cuenta la seguridad

Para seguir aprendiendo, exploren:

- Redes en Docker
- Volúmenes de Docker
- Orquestación de contenedores (Kubernetes)
- CI/CD con Docker

## Recursos

- [Documentación oficial de Docker](https://docs.docker.com/)
- [Docker Hub](https://hub.docker.com/)
- [Documentación de Docker Compose](https://docs.docker.com/compose/)
