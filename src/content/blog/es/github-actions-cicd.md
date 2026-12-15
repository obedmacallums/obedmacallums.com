---
author: Obed Macallums
pubDatetime: 2025-09-12T15:30:00Z
title: "CI/CD con GitHub Actions: pruebas y despliegue automatizados"
featured: false
draft: false
tags:
  - github
  - cicd
  - devops
  - automation
  - testing
  - deployment
description: "Aprende a implementar integración y despliegue continuos con GitHub Actions. Esta guía completa cubre las pruebas, la compilación y el despliegue automatizados de aplicaciones con workflows prácticos y buenas prácticas."
translationOf: "github-actions-cicd"
sourceHash: "00ecb70b30d3f6143faa3fc08f007f7edf5a939d5f79c83b651dc47200578065"
translatedAt: "2026-12-15T06:45:59.426Z"
---

La **integración continua y el despliegue continuo (CI/CD)** son prácticas fundamentales en el desarrollo de software moderno que automatizan el proceso de probar, compilar y desplegar aplicaciones. **GitHub Actions** ofrece una plataforma potente para implementar estas prácticas directamente en tu repositorio de GitHub, agilizando tu flujo de desarrollo y garantizando la calidad del código.

## Tabla de contenidos

## ¿Qué es CI/CD?

La **integración continua (CI)** es la práctica de fusionar con frecuencia los cambios de código en un repositorio compartido, donde compilaciones y pruebas automatizadas verifican la integración. El **despliegue continuo (CD)** va más allá al desplegar automáticamente los cambios validados en los entornos de producción.

### Beneficios de CI/CD

- **Detección temprana de bugs**: las pruebas automatizadas detectan problemas antes de que lleguen a producción
- **Ciclos de desarrollo más rápidos**: los procesos automatizados reducen la intervención manual
- **Despliegues consistentes**: los procesos de despliegue estandarizados reducen el error humano
- **Mejor calidad del código**: las revisiones de código y las verificaciones automatizadas mantienen los estándares
- **Menor riesgo**: los despliegues pequeños y frecuentes son más fáciles de diagnosticar y revertir

## Introducción a GitHub Actions

**GitHub Actions** es la plataforma nativa de CI/CD de GitHub que te permite automatizar workflows directamente desde tu repositorio. Usa archivos YAML para definir workflows que pueden activarse mediante diversos eventos.

### Conceptos clave

- **Workflow**: un proceso automatizado configurable compuesto por jobs
- **Job**: un conjunto de steps que se ejecutan en el mismo runner
- **Step**: una tarea individual que puede ejecutar comandos o actions
- **Runner**: un servidor que ejecuta tus workflows (alojado por GitHub o autoalojado)
- **Action**: una unidad de código reutilizable que se puede compartir entre workflows

## Configurar tu primer workflow

Crea un directorio `.github/workflows` en la raíz de tu repositorio y agrega un archivo YAML para definir tu workflow.

### Estructura básica de un workflow

```yaml
name: CI/CD Pipeline

on:
  push:
    branches: [ main, develop ]
  pull_request:
    branches: [ main ]

jobs:
  test:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    - name: Setup Node.js
      uses: actions/setup-node@v4
      with:
        node-version: '18'
        cache: 'npm'
    
    - name: Install dependencies
      run: npm ci
    
    - name: Run tests
      run: npm test
```

### Disparadores de workflows

GitHub Actions admite diversos disparadores:

```yaml
on:
  # Trigger on push to specific branches
  push:
    branches: [ main, develop ]
    paths: [ 'src/**' ]
  
  # Trigger on pull requests
  pull_request:
    branches: [ main ]
  
  # Trigger on schedule (cron syntax)
  schedule:
    - cron: '0 2 * * 1'  # Every Monday at 2 AM
  
  # Manual trigger
  workflow_dispatch:
  
  # Trigger on releases
  release:
    types: [ published ]
```

## Workflows de pruebas automatizadas

### Pruebas de una aplicación Node.js

```yaml
name: Node.js CI

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    
    strategy:
      matrix:
        node-version: [16, 18, 20]
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Use Node.js ${{ matrix.node-version }}
      uses: actions/setup-node@v4
      with:
        node-version: ${{ matrix.node-version }}
        cache: 'npm'
    
    - name: Install dependencies
      run: npm ci
    
    - name: Run linting
      run: npm run lint
    
    - name: Run tests
      run: npm test -- --coverage
    
    - name: Upload coverage to Codecov
      uses: codecov/codecov-action@v3
      with:
        file: ./coverage/lcov.info
```

### Pruebas de una aplicación Python

```yaml
name: Python CI

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    
    strategy:
      matrix:
        python-version: [3.8, 3.9, '3.10', 3.11]
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Set up Python ${{ matrix.python-version }}
      uses: actions/setup-python@v4
      with:
        python-version: ${{ matrix.python-version }}
    
    - name: Install dependencies
      run: |
        python -m pip install --upgrade pip
        pip install flake8 pytest pytest-cov
        if [ -f requirements.txt ]; then pip install -r requirements.txt; fi
    
    - name: Lint with flake8
      run: |
        flake8 . --count --select=E9,F63,F7,F82 --show-source --statistics
        flake8 . --count --exit-zero --max-complexity=10 --max-line-length=127 --statistics
    
    - name: Test with pytest
      run: pytest --cov=./ --cov-report=xml
    
    - name: Upload coverage to Codecov
      uses: codecov/codecov-action@v3
```

### Pruebas con Docker

```yaml
name: Docker CI

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Build Docker image
      run: docker build -t myapp:test .
    
    - name: Run tests in container
      run: docker run --rm myapp:test npm test
    
    - name: Run security scan
      uses: aquasecurity/trivy-action@master
      with:
        image-ref: 'myapp:test'
        format: 'sarif'
        output: 'trivy-results.sarif'
    
    - name: Upload Trivy scan results
      uses: github/codeql-action/upload-sarif@v2
      with:
        sarif_file: 'trivy-results.sarif'
```

## Workflows de despliegue

### Despliegue de un sitio estático

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches: [ main ]

jobs:
  deploy:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Setup Node.js
      uses: actions/setup-node@v4
      with:
        node-version: '18'
        cache: 'npm'
    
    - name: Install and build
      run: |
        npm ci
        npm run build
    
    - name: Deploy to GitHub Pages
      uses: peaceiris/actions-gh-pages@v3
      with:
        github_token: ${{ secrets.GITHUB_TOKEN }}
        publish_dir: ./dist
```

### Despliegue en AWS

```yaml
name: Deploy to AWS

on:
  push:
    branches: [ main ]

jobs:
  deploy:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Configure AWS credentials
      uses: aws-actions/configure-aws-credentials@v4
      with:
        aws-access-key-id: ${{ secrets.AWS_ACCESS_KEY_ID }}
        aws-secret-access-key: ${{ secrets.AWS_SECRET_ACCESS_KEY }}
        aws-region: us-east-1
    
    - name: Deploy to S3
      run: |
        aws s3 sync ./dist s3://${{ secrets.S3_BUCKET_NAME }} --delete
    
    - name: Invalidate CloudFront
      run: |
        aws cloudfront create-invalidation \
          --distribution-id ${{ secrets.CLOUDFRONT_ID }} \
          --paths "/*"
```

### Despliegue en un registro de Docker

```yaml
name: Build and Push Docker Image

on:
  push:
    branches: [ main ]
    tags: [ 'v*' ]

jobs:
  build-and-push:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Set up Docker Buildx
      uses: docker/setup-buildx-action@v3
    
    - name: Log in to Docker Hub
      uses: docker/login-action@v3
      with:
        username: ${{ secrets.DOCKER_USERNAME }}
        password: ${{ secrets.DOCKER_PASSWORD }}
    
    - name: Extract metadata
      id: meta
      uses: docker/metadata-action@v5
      with:
        images: myusername/myapp
        tags: |
          type=ref,event=branch
          type=ref,event=pr
          type=semver,pattern={{version}}
          type=semver,pattern={{major}}.{{minor}}
    
    - name: Build and push
      uses: docker/build-push-action@v5
      with:
        context: .
        push: true
        tags: ${{ steps.meta.outputs.tags }}
        labels: ${{ steps.meta.outputs.labels }}
        cache-from: type=gha
        cache-to: type=gha,mode=max
```

## Workflows avanzados

### Despliegue en múltiples entornos

```yaml
name: Multi-Environment Deployment

on:
  push:
    branches: [ main, develop ]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
    - uses: actions/checkout@v4
    - name: Run tests
      run: npm test

  deploy-staging:
    needs: test
    if: github.ref == 'refs/heads/develop'
    runs-on: ubuntu-latest
    environment: staging
    steps:
    - name: Deploy to staging
      run: echo "Deploying to staging environment"

  deploy-production:
    needs: test
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    environment: production
    steps:
    - name: Deploy to production
      run: echo "Deploying to production environment"
```

### Compilaciones con matriz

```yaml
name: Matrix Build

on: [push, pull_request]

jobs:
  test:
    runs-on: ${{ matrix.os }}
    
    strategy:
      matrix:
        os: [ubuntu-latest, windows-latest, macOS-latest]
        node-version: [16, 18, 20]
        include:
          - os: ubuntu-latest
            node-version: 20
            upload-coverage: true
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Use Node.js ${{ matrix.node-version }}
      uses: actions/setup-node@v4
      with:
        node-version: ${{ matrix.node-version }}
    
    - name: Install and test
      run: |
        npm ci
        npm test
    
    - name: Upload coverage
      if: matrix.upload-coverage
      uses: codecov/codecov-action@v3
```

## Trabajar con secrets y variables de entorno

### Gestión de secrets

Guarda la información sensible en los secrets del repositorio de GitHub:

1. Ve a Settings → Secrets and variables → Actions
2. Haz clic en "New repository secret"
3. Agrega tu secret (por ejemplo, claves de API o credenciales de despliegue)

```yaml
steps:
- name: Deploy with secret
  env:
    API_KEY: ${{ secrets.API_KEY }}
    DATABASE_URL: ${{ secrets.DATABASE_URL }}
  run: ./deploy.sh
```

### Variables de entorno

```yaml
env:
  NODE_ENV: production
  BUILD_VERSION: ${{ github.sha }}

jobs:
  build:
    runs-on: ubuntu-latest
    env:
      CUSTOM_VAR: "job-level-variable"
    
    steps:
    - name: Build with environment
      env:
        STEP_VAR: "step-level-variable"
      run: |
        echo "Node environment: $NODE_ENV"
        echo "Build version: $BUILD_VERSION"
        echo "Custom variable: $CUSTOM_VAR"
        echo "Step variable: $STEP_VAR"
```

## Buenas prácticas

### Seguridad

- **Nunca hagas commit de secrets** en tu repositorio
- Usa **secrets del repositorio** para los datos sensibles
- **Limita los permisos del workflow** con la clave `permissions`
- **Fija las versiones de las actions** a tags o SHAs de commit específicos

```yaml
permissions:
  contents: read
  packages: write

steps:
- uses: actions/checkout@v4  # Pin to specific version
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
```

### Optimización del rendimiento

```yaml
jobs:
  test:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    # Cache dependencies
    - name: Cache node modules
      uses: actions/cache@v3
      with:
        path: ~/.npm
        key: ${{ runner.os }}-node-${{ hashFiles('**/package-lock.json') }}
        restore-keys: |
          ${{ runner.os }}-node-
    
    # Use npm ci instead of npm install
    - name: Install dependencies
      run: npm ci
    
    # Run jobs in parallel when possible
    - name: Run tests in parallel
      run: npm test -- --parallel
```

### Manejo de errores y notificaciones

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    
    steps:
    - name: Deploy application
      id: deploy
      continue-on-error: true
      run: ./deploy.sh
    
    - name: Notify on failure
      if: steps.deploy.outcome == 'failure'
      uses: 8398a7/action-slack@v3
      with:
        status: failure
        channel: '#deployments'
        webhook_url: ${{ secrets.SLACK_WEBHOOK }}
    
    - name: Rollback on failure
      if: steps.deploy.outcome == 'failure'
      run: ./rollback.sh
```

## Monitoreo y depuración

### Insignias de estado del workflow

Agrega insignias de estado a tu README:

```markdown
![CI/CD Pipeline](https://github.com/username/repo/workflows/CI%2FCD%20Pipeline/badge.svg)
```

### Depuración de workflows

```yaml
steps:
- name: Debug information
  run: |
    echo "Event name: ${{ github.event_name }}"
    echo "Repository: ${{ github.repository }}"
    echo "Branch: ${{ github.ref }}"
    echo "Commit SHA: ${{ github.sha }}"
    echo "Runner OS: ${{ runner.os }}"
    env

- name: Enable debug logging
  run: echo "::debug::Debug message"
```

## Casos de uso comunes

### Gestión automatizada de releases

```yaml
name: Release

on:
  push:
    tags:
      - 'v*'

jobs:
  release:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Build artifacts
      run: |
        npm ci
        npm run build
        tar -czf release.tar.gz dist/
    
    - name: Create Release
      uses: actions/create-release@v1
      env:
        GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      with:
        tag_name: ${{ github.ref }}
        release_name: Release ${{ github.ref }}
        draft: false
        prerelease: false
    
    - name: Upload Release Asset
      uses: actions/upload-release-asset@v1
      env:
        GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      with:
        upload_url: ${{ steps.create_release.outputs.upload_url }}
        asset_path: ./release.tar.gz
        asset_name: release.tar.gz
        asset_content_type: application/gzip
```

### Verificaciones de calidad del código

```yaml
name: Code Quality

on: [push, pull_request]

jobs:
  quality:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Run ESLint
      run: npx eslint . --ext .js,.jsx,.ts,.tsx
    
    - name: Run Prettier
      run: npx prettier --check .
    
    - name: Run type checking
      run: npx tsc --noEmit
    
    - name: SonarCloud Scan
      uses: SonarSource/sonarcloud-github-action@master
      env:
        GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}
```

## Conclusión

**GitHub Actions** ofrece una plataforma completa para implementar pipelines de CI/CD robustos que pueden mejorar significativamente tu flujo de desarrollo. Al automatizar los procesos de pruebas, compilación y despliegue, puedes:

- **Reducir los errores manuales** y aumentar la confiabilidad de los despliegues
- **Acelerar los ciclos de desarrollo** mediante procesos automatizados
- **Mantener una calidad de código consistente** con verificaciones automatizadas
- **Habilitar una retroalimentación rápida** para los equipos de desarrollo
- **Escalar los procesos de despliegue** a múltiples entornos

La clave para implementar CI/CD con éxito es empezar con algo simple e ir agregando complejidad gradualmente a medida que crecen tus necesidades. Comienza con workflows básicos de pruebas y luego amplíalos para incluir la automatización del despliegue, el escaneo de seguridad y funcionalidades avanzadas como los despliegues en múltiples entornos y las compilaciones con matriz.

Recuerda seguir las buenas prácticas de seguridad, optimizar el rendimiento y monitorear tus workflows para asegurarte de que sigan cumpliendo eficazmente tus objetivos de desarrollo. Con GitHub Actions, tienes las herramientas para construir una automatización sofisticada que escala con las necesidades de tu proyecto.
