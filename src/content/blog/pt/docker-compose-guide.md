---
author: Obed Macallums
pubDatetime: 2025-09-28T16:30:00Z
title: "Docker Compose: orquestrando aplicações multi-contêiner"
featured: false
draft: false
tags:
  - docker
  - devops
  - containers
  - docker-compose
  - orchestration
description: "Aprenda a usar o Docker Compose para definir, configurar e gerenciar aplicações multi-contêiner. Este guia completo cobre desde os conceitos básicos até técnicas avançadas de orquestração, com exemplos práticos."
translationOf: "docker-compose-guide"
sourceHash: "4d62bd41ee07c8b6358812478c3f8b2d5c7629da495ff3f90b39425f1b95c4f5"
translatedAt: "2026-12-15T12:59:33.696Z"
---

O Docker Compose é uma ferramenta poderosa para definir e executar aplicações Docker com vários contêineres. Com o Compose, você pode usar um arquivo YAML para configurar os serviços, as redes e os volumes da sua aplicação e, depois, criar e iniciar todos os serviços com um único comando.

## Índice

## O que é o Docker Compose?

O Docker Compose é uma ferramenta que permite definir e gerenciar aplicações Docker multi-contêiner usando um arquivo de configuração YAML simples chamado `docker-compose.yml`. Em vez de executar vários comandos `docker run`, você pode definir toda a stack da sua aplicação em um único arquivo e gerenciá-la como uma única unidade.

### Principais benefícios

- **Gerenciamento simplificado de vários contêineres**: defina aplicações complexas com vários serviços interconectados
- **Consistência entre ambientes**: garanta a mesma configuração em desenvolvimento, testes e produção
- **Descoberta de serviços fácil**: os contêineres podem se comunicar usando os nomes dos serviços como hostnames
- **Gerenciamento de volumes e redes**: crie e gerencie recursos compartilhados automaticamente
- **Escalabilidade**: aumente ou diminua a escala dos serviços facilmente com comandos simples

## Instalando o Docker Compose

O Docker Compose já vem pré-instalado com o Docker Desktop no Windows e no macOS. Para instalações no Linux:

### Usando o Docker Desktop
Se você tem o Docker Desktop instalado, o Docker Compose já está disponível.

### Instalação standalone (Linux)
```bash
# Download the latest version
sudo curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose

# Make it executable
sudo chmod +x /usr/local/bin/docker-compose

# Verify installation
docker-compose --version
```

### Usando pip
```bash
pip install docker-compose
```

## Estrutura básica de um arquivo Docker Compose

Um arquivo `docker-compose.yml` define os serviços, as redes e os volumes da sua aplicação:

```yaml
version: '3.8'  # Compose file format version

services:
  service1:
    # Service configuration
  service2:
    # Service configuration

networks:
  # Network definitions (optional)

volumes:
  # Volume definitions (optional)
```

## Comandos essenciais do Docker Compose

### Comandos básicos

```bash
# Start all services in detached mode
docker-compose up -d

# Start all services in foreground
docker-compose up

# Stop all services
docker-compose down

# View running services
docker-compose ps

# View logs from all services
docker-compose logs

# View logs from a specific service
docker-compose logs service-name

# Restart a specific service
docker-compose restart service-name

# Build or rebuild services
docker-compose build

# Pull latest images for all services
docker-compose pull
```

### Comandos avançados

```bash
# Scale a service to multiple instances
docker-compose up --scale web=3

# Execute a command in a running container
docker-compose exec service-name bash

# Run a one-time command
docker-compose run service-name command

# Remove stopped containers
docker-compose rm

# Stop and remove containers, networks, and volumes
docker-compose down --volumes --remove-orphans
```

## Exemplos práticos

### Exemplo 1: aplicação web simples com banco de dados

Crie um arquivo `docker-compose.yml` para uma aplicação web com um banco de dados PostgreSQL:

```yaml
version: '3.8'

services:
  web:
    build: .
    ports:
      - "8000:8000"
    depends_on:
      - db
    environment:
      - DATABASE_URL=postgresql://user:password@db:5432/myapp
    volumes:
      - .:/app
    command: python manage.py runserver 0.0.0.0:8000

  db:
    image: postgres:13
    environment:
      POSTGRES_DB: myapp
      POSTGRES_USER: user
      POSTGRES_PASSWORD: password
    volumes:
      - postgres_data:/var/lib/postgresql/data
    ports:
      - "5432:5432"

volumes:
  postgres_data:
```

### Exemplo 2: aplicação full-stack (React + Node.js + MongoDB)

```yaml
version: '3.8'

services:
  frontend:
    build:
      context: ./frontend
      dockerfile: Dockerfile
    ports:
      - "3000:3000"
    depends_on:
      - backend
    environment:
      - REACT_APP_API_URL=http://localhost:5000

  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile
    ports:
      - "5000:5000"
    depends_on:
      - mongo
    environment:
      - MONGODB_URI=mongodb://mongo:27017/myapp
      - JWT_SECRET=your-secret-key
    volumes:
      - ./backend:/app
      - /app/node_modules

  mongo:
    image: mongo:5.0
    restart: always
    ports:
      - "27017:27017"
    volumes:
      - mongo_data:/data/db
    environment:
      MONGO_INITDB_ROOT_USERNAME: admin
      MONGO_INITDB_ROOT_PASSWORD: password

volumes:
  mongo_data:
```

### Exemplo 3: ambiente de desenvolvimento com vários serviços

```yaml
version: '3.8'

services:
  app:
    build:
      context: .
      target: development
    ports:
      - "3000:3000"
    volumes:
      - .:/app
      - /app/node_modules
    environment:
      - NODE_ENV=development
      - DATABASE_URL=postgres://user:pass@postgres:5432/devdb
      - REDIS_URL=redis://redis:6379
    depends_on:
      - postgres
      - redis

  postgres:
    image: postgres:13
    environment:
      POSTGRES_DB: devdb
      POSTGRES_USER: user
      POSTGRES_PASSWORD: pass
    volumes:
      - postgres_data:/var/lib/postgresql/data
    ports:
      - "5432:5432"

  redis:
    image: redis:6-alpine
    ports:
      - "6379:6379"
    volumes:
      - redis_data:/data

  nginx:
    image: nginx:alpine
    ports:
      - "80:80"
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf
    depends_on:
      - app

volumes:
  postgres_data:
  redis_data:
```

## Configuração avançada

### Variáveis de ambiente

Use arquivos de ambiente para gerenciar as configurações:

```yaml
# docker-compose.yml
version: '3.8'

services:
  web:
    build: .
    env_file:
      - .env
      - .env.local
    environment:
      - NODE_ENV=production
```

Crie um arquivo `.env`:
```bash
DATABASE_URL=postgresql://user:password@localhost:5432/myapp
API_KEY=your-api-key
DEBUG=false
```

### Redes personalizadas

Defina redes personalizadas para isolar os serviços:

```yaml
version: '3.8'

services:
  frontend:
    image: nginx
    networks:
      - frontend-network

  backend:
    image: node:14
    networks:
      - frontend-network
      - backend-network

  database:
    image: postgres
    networks:
      - backend-network

networks:
  frontend-network:
    driver: bridge
  backend-network:
    driver: bridge
    internal: true  # No external access
```

### Health checks

Adicione health checks para garantir que os serviços estejam prontos:

```yaml
version: '3.8'

services:
  web:
    build: .
    ports:
      - "8000:8000"
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8000/health"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 40s
    depends_on:
      db:
        condition: service_healthy

  db:
    image: postgres:13
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 10s
      timeout: 5s
      retries: 5
```

### Limites de recursos

Controle o uso de recursos:

```yaml
version: '3.8'

services:
  web:
    image: nginx
    deploy:
      resources:
        limits:
          cpus: '0.5'
          memory: 512M
        reservations:
          cpus: '0.25'
          memory: 256M
      restart_policy:
        condition: on-failure
        delay: 5s
        max_attempts: 3
```

## Boas práticas

### 1. Use tags de imagem específicas
```yaml
# Good
services:
  db:
    image: postgres:13.4

# Avoid
services:
  db:
    image: postgres:latest
```

### 2. Use builds multi-stage
```yaml
# Dockerfile
FROM node:14 AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production

FROM node:14-alpine AS production
WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY . .
CMD ["npm", "start"]
```

### 3. Separe os arquivos de configuração
Use arquivos compose diferentes para cada ambiente:

```bash
# Development
docker-compose -f docker-compose.yml -f docker-compose.dev.yml up

# Production
docker-compose -f docker-compose.yml -f docker-compose.prod.yml up
```

### 4. Use volumes nomeados para persistência de dados
```yaml
volumes:
  postgres_data:
    driver: local
  redis_data:
    external: true  # Use existing volume
```

### 5. Considerações de segurança
```yaml
services:
  db:
    image: postgres:13
    environment:
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    secrets:
      - db_password

secrets:
  db_password:
    file: ./db_password.txt
```

## Solução de problemas comuns

### 1. Conflitos de porta
```bash
# Check which process is using a port
lsof -i :8080

# Use different host ports
ports:
  - "8081:8080"  # Host:Container
```

### 2. Problemas com montagem de volumes
```bash
# Check volume permissions
docker-compose exec service-name ls -la /mounted/path

# Fix permission issues in Dockerfile
RUN chown -R user:user /app
```

### 3. Dependências entre serviços
```yaml
services:
  web:
    depends_on:
      - db
    # Use wait scripts or health checks for true dependency
    command: ["./wait-for-it.sh", "db:5432", "--", "npm", "start"]
```

### 4. Depurando serviços
```bash
# View detailed logs
docker-compose logs --follow service-name

# Execute commands in containers
docker-compose exec service-name bash

# Check service status
docker-compose ps
```

## Considerações para produção

### Usando o modo Docker Swarm
Para orquestração em produção, considere o Docker Swarm:

```bash
# Initialize swarm
docker swarm init

# Deploy stack
docker stack deploy -c docker-compose.yml myapp

# Scale services
docker service scale myapp_web=3
```

### Alternativa: Kubernetes
Para implantações maiores, considere migrar para o Kubernetes usando ferramentas como o Kompose:

```bash
# Convert docker-compose.yml to Kubernetes manifests
kompose convert -f docker-compose.yml
```

## Conclusão

O Docker Compose é uma ferramenta essencial para o desenvolvimento e a implantação de aplicações modernas. Ele simplifica o gerenciamento de aplicações multi-contêiner, garante consistência entre ambientes e possibilita fluxos de desenvolvimento ágeis. Ao dominar o Docker Compose, você consegue orquestrar com eficiência aplicações complexas, desde serviços web simples até aplicações full-stack com vários bancos de dados e serviços.

Seja desenvolvendo localmente, configurando pipelines de CI/CD ou implantando em produção, o Docker Compose oferece a base para o gerenciamento de aplicações em contêineres. Combinado com boas práticas de segurança, monitoramento e gerenciamento de recursos, o Docker Compose se torna uma ferramenta poderosa no seu kit de DevOps.
