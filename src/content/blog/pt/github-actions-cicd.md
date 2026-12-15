---
author: Obed Macallums
pubDatetime: 2025-09-12T15:30:00Z
title: "CI/CD com GitHub Actions: testes e deploy automatizados"
featured: false
draft: false
tags:
  - github
  - cicd
  - devops
  - automation
  - testing
  - deployment
description: "Aprenda a implementar integração e deploy contínuos com GitHub Actions. Este guia completo aborda testes, build e deploy automatizados de aplicações com workflows práticos e boas práticas."
translationOf: "github-actions-cicd"
sourceHash: "00ecb70b30d3f6143faa3fc08f007f7edf5a939d5f79c83b651dc47200578065"
translatedAt: "2026-12-15T03:03:47.575Z"
---

**Integração Contínua e Deploy Contínuo (CI/CD)** são práticas fundamentais no desenvolvimento de software moderno, que automatizam o processo de testar, fazer o build e fazer o deploy de aplicações. O **GitHub Actions** oferece uma plataforma poderosa para implementar essas práticas diretamente no seu repositório do GitHub, agilizando seu fluxo de desenvolvimento e garantindo a qualidade do código.

## Índice

## O que é CI/CD?

**Integração Contínua (CI)** é a prática de mesclar com frequência alterações de código em um repositório compartilhado, onde builds e testes automatizados verificam a integração. O **Deploy Contínuo (CD)** vai além, fazendo o deploy automático das alterações validadas para os ambientes de produção.

### Benefícios do CI/CD

- **Detecção precoce de bugs**: testes automatizados encontram problemas antes que cheguem à produção
- **Ciclos de desenvolvimento mais rápidos**: processos automatizados reduzem a intervenção manual
- **Deploys consistentes**: processos de deploy padronizados reduzem o erro humano
- **Melhor qualidade de código**: revisões de código e verificações automatizadas mantêm os padrões
- **Menor risco**: deploys pequenos e frequentes são mais fáceis de diagnosticar e reverter

## Introdução ao GitHub Actions

O **GitHub Actions** é a plataforma nativa de CI/CD do GitHub, que permite automatizar workflows diretamente a partir do seu repositório. Ele usa arquivos YAML para definir workflows que podem ser disparados por diversos eventos.

### Conceitos principais

- **Workflow**: um processo automatizado configurável composto por jobs
- **Job**: um conjunto de steps executados no mesmo runner
- **Step**: uma tarefa individual que pode executar comandos ou actions
- **Runner**: um servidor que executa seus workflows (hospedado pelo GitHub ou auto-hospedado)
- **Action**: uma unidade de código reutilizável que pode ser compartilhada entre workflows

## Configurando seu primeiro workflow

Crie um diretório `.github/workflows` na raiz do seu repositório e adicione um arquivo YAML para definir seu workflow.

### Estrutura básica de um workflow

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

### Gatilhos de workflow

O GitHub Actions suporta diversos gatilhos:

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

## Workflows de testes automatizados

### Testando uma aplicação Node.js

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

### Testando uma aplicação Python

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

### Testes com Docker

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

## Workflows de deploy

### Deploy de site estático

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

### Deploy na AWS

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

### Deploy em um registry Docker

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

## Workflows avançados

### Deploy em múltiplos ambientes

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

### Builds com matriz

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

## Trabalhando com secrets e variáveis de ambiente

### Gerenciando secrets

Armazene informações sensíveis nos secrets do repositório no GitHub:

1. Acesse Settings → Secrets and variables → Actions
2. Clique em "New repository secret"
3. Adicione seu secret (por exemplo, chaves de API, credenciais de deploy)

```yaml
steps:
- name: Deploy with secret
  env:
    API_KEY: ${{ secrets.API_KEY }}
    DATABASE_URL: ${{ secrets.DATABASE_URL }}
  run: ./deploy.sh
```

### Variáveis de ambiente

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

## Boas práticas

### Segurança

- **Nunca faça commit de secrets** no seu repositório
- Use **secrets do repositório** para dados sensíveis
- **Limite as permissões do workflow** usando a chave `permissions`
- **Fixe as versões das actions** em tags específicas ou SHAs de commit

```yaml
permissions:
  contents: read
  packages: write

steps:
- uses: actions/checkout@v4  # Pin to specific version
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
```

### Otimização de desempenho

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

### Tratamento de erros e notificações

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

## Monitoramento e depuração

### Badges de status do workflow

Adicione badges de status ao seu README:

```markdown
![CI/CD Pipeline](https://github.com/username/repo/workflows/CI%2FCD%20Pipeline/badge.svg)
```

### Depurando workflows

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

## Casos de uso comuns

### Gerenciamento automatizado de releases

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

### Verificações de qualidade de código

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

## Conclusão

O **GitHub Actions** oferece uma plataforma completa para implementar pipelines de CI/CD robustos, que podem melhorar significativamente seu fluxo de desenvolvimento. Ao automatizar os processos de teste, build e deploy, você pode:

- **Reduzir erros manuais** e aumentar a confiabilidade dos deploys
- **Acelerar os ciclos de desenvolvimento** por meio de processos automatizados
- **Manter a qualidade do código consistente** com verificações automatizadas
- **Viabilizar feedback rápido** para as equipes de desenvolvimento
- **Escalar os processos de deploy** em múltiplos ambientes

A chave para uma implementação de CI/CD bem-sucedida é começar de forma simples e adicionar complexidade gradualmente, à medida que suas necessidades crescem. Comece com workflows básicos de testes e depois expanda para incluir automação de deploy, varredura de segurança e recursos avançados, como deploys em múltiplos ambientes e builds com matriz.

Lembre-se de seguir as boas práticas de segurança, otimizar o desempenho e monitorar seus workflows para garantir que eles continuem atendendo de forma eficaz aos seus objetivos de desenvolvimento. Com o GitHub Actions, você tem as ferramentas para construir automações sofisticadas que escalam junto com as necessidades do seu projeto.
