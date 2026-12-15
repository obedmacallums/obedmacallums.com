---
title: "Introducción a Kubernetes: orquestación de contenedores a escala"
author: Obed Macallums
pubDatetime: 2025-04-30T10:00:00Z
description: "Una guía introductoria a Kubernetes que explica sus conceptos fundamentales, su arquitectura, sus casos de uso y por qué es esencial para el despliegue de aplicaciones modernas."
tags:
  - kubernetes
  - orchestration
  - containers
  - devops
  - cloud
  - architecture
featured: true
draft: false
translationOf: "introduction-to-kubernetes"
sourceHash: "63d8ab87119d715ddfcce78a6004f490503b59f06a892a0543ff8901d481d79e"
translatedAt: "2026-12-15T06:45:59.426Z"
---

Kubernetes, a menudo abreviado como K8s, es un sistema de código abierto para automatizar el despliegue, el escalado y la gestión de aplicaciones en contenedores. Diseñado originalmente por Google y mantenido actualmente por la Cloud Native Computing Foundation (CNCF), agrupa los contenedores que conforman una aplicación en unidades lógicas para facilitar su gestión y descubrimiento.

## Tabla de contenidos

## ¿Por qué Kubernetes?

A medida que las aplicaciones crecen en complejidad y escala, gestionar manualmente contenedores individuales en varias máquinas se vuelve ineficiente y propenso a errores. Kubernetes ofrece un framework robusto y listo para producción que maneja estas complejidades, con funciones como:

- **Despliegues y reversiones automatizados:** despliega cambios de forma gradual mientras supervisa la salud de la aplicación, lo que permite revertirlos rápidamente si algo sale mal.
- **Descubrimiento de servicios y balanceo de carga:** expone contenedores mediante nombres DNS o sus propias direcciones IP. Si el tráfico hacia un contenedor es alto, Kubernetes puede balancear la carga y distribuir el tráfico de red para que el despliegue se mantenga estable.
- **Orquestación del almacenamiento:** monta automáticamente los sistemas de almacenamiento que elijas, ya sea almacenamiento local, proveedores de nube pública como AWS o GCP, o sistemas de almacenamiento en red como NFS o iSCSI.
- **Autorreparación:** reinicia los contenedores que fallan, reemplaza y reprograma contenedores cuando los nodos dejan de funcionar, elimina los contenedores que no responden a las comprobaciones de salud definidas por el usuario y no los anuncia a los clientes hasta que estén listos para atender solicitudes.
- **Gestión de secretos y configuración:** despliega y actualiza secretos (como contraseñas o claves de API) y la configuración de la aplicación sin reconstruir las imágenes de los contenedores y sin exponer los secretos en la configuración de tu stack.
- **Escalado horizontal:** escala tu aplicación hacia arriba o hacia abajo con un simple comando, mediante una interfaz de usuario o automáticamente según el uso de CPU u otras métricas personalizadas.
- **Ejecución por lotes:** además de servicios, Kubernetes puede gestionar tus cargas de trabajo por lotes y de CI, reemplazando los contenedores que fallan, si así lo deseas.

## Arquitectura de Kubernetes

Un clúster de Kubernetes consiste en un conjunto de máquinas de trabajo, llamadas **Nodos** (Nodes), que ejecutan aplicaciones en contenedores. Todo clúster tiene al menos un nodo de trabajo. Los nodos de trabajo alojan los **Pods**, que son los componentes de la carga de trabajo de la aplicación. El **Plano de control** (Control Plane) gestiona los nodos de trabajo y los Pods del clúster.

### Componentes del plano de control

Los componentes del plano de control toman decisiones globales sobre el clúster (por ejemplo, la planificación), además de detectar y responder a eventos del clúster (por ejemplo, iniciar un nuevo pod cuando no se cumple el campo `replicas` de un deployment). Los componentes del plano de control pueden ejecutarse en cualquier máquina del clúster, pero por simplicidad, los scripts de instalación suelen iniciar todos los componentes del plano de control en la misma máquina, la cual no ejecuta contenedores de usuario.

- **kube-apiserver:** el servidor de API es el front end del plano de control de Kubernetes. Expone la API de Kubernetes.
- **etcd:** almacén clave-valor consistente y de alta disponibilidad que Kubernetes usa como almacenamiento de respaldo para todos los datos del clúster.
- **kube-scheduler:** vigila los Pods recién creados que no tienen un nodo asignado y selecciona un nodo donde ejecutarlos según los requisitos de recursos, las políticas y las especificaciones de afinidad.
- **kube-controller-manager:** ejecuta los procesos de los controladores. Lógicamente, cada controlador es un proceso independiente, pero para reducir la complejidad, todos se compilan en un único binario y se ejecutan en un solo proceso. Entre ellos están el controlador de nodos, el controlador de replicación, el controlador de endpoints y los controladores de cuentas de servicio y tokens.
- **cloud-controller-manager:** (opcional) incorpora la lógica de control específica de la nube. Permite vincular tu clúster con la API de tu proveedor de nube.

### Componentes del nodo

Los componentes del nodo se ejecutan en cada nodo, mantienen los pods en ejecución y proporcionan el entorno de ejecución de Kubernetes.

- **Kubelet:** un agente que se ejecuta en cada nodo del clúster. Se asegura de que los contenedores estén en ejecución dentro de un Pod. Recibe un conjunto de PodSpecs proporcionados mediante diversos mecanismos y garantiza que los contenedores descritos en esos PodSpecs estén en ejecución y en buen estado.
- **Kube-proxy:** un proxy de red que se ejecuta en cada nodo de tu clúster e implementa parte del concepto de Service de Kubernetes. Mantiene reglas de red en los nodos que permiten la comunicación de red con tus Pods desde sesiones de red dentro o fuera del clúster.
- **Container Runtime:** el software responsable de ejecutar los contenedores. Kubernetes admite varios entornos de ejecución de contenedores: Docker, containerd, CRI-O y cualquier implementación de la CRI (Container Runtime Interface) de Kubernetes.

## Conceptos fundamentales

Comprender estos objetos fundamentales de Kubernetes es clave para usar la plataforma de forma eficaz:

- **Pods:** las unidades desplegables más pequeñas que Kubernetes crea y gestiona. Un Pod representa una única instancia de un proceso en ejecución en tu clúster. Los Pods contienen uno o más contenedores (como contenedores Docker), con almacenamiento y recursos de red compartidos, y una especificación de cómo ejecutar los contenedores.
- **Services:** una forma abstracta de exponer como servicio de red una aplicación que se ejecuta en un conjunto de Pods. Con Kubernetes no necesitas modificar tu aplicación para usar un mecanismo de descubrimiento de servicios desconocido. Kubernetes asigna a los Pods sus propias direcciones IP y un único nombre DNS para un conjunto de Pods, y puede balancear la carga entre ellos.
- **Volumes:** proporcionan almacenamiento persistente para los contenedores dentro de un Pod. Kubernetes admite muchos tipos de volúmenes (locales, específicos de proveedores de nube, NFS, etc.).
- **Namespaces:** proporcionan un mecanismo para aislar grupos de recursos dentro de un mismo clúster. Los nombres de los recursos deben ser únicos dentro de un namespace, pero no entre namespaces. Están pensados para entornos con muchos usuarios repartidos en varios equipos o proyectos.
- **Deployments:** proporcionan actualizaciones declarativas para Pods y ReplicaSets. Describes un estado deseado en un objeto Deployment, y el Deployment Controller cambia el estado real al estado deseado a un ritmo controlado. Puedes definir Deployments para crear nuevos ReplicaSets, o eliminar Deployments existentes y adoptar todos sus recursos con nuevos Deployments.
- **ReplicaSets:** garantizan que un número determinado de réplicas de un Pod esté en ejecución en todo momento. Aunque los Deployments son la forma recomendada de gestionar la replicación, entender los ReplicaSets ayuda a comprender cómo funcionan los Deployments.
- **ConfigMaps:** se usan para almacenar datos de configuración no confidenciales en pares clave-valor. Los Pods pueden consumir ConfigMaps como variables de entorno, argumentos de línea de comandos o archivos de configuración en un volumen.
- **Secrets:** similares a los ConfigMaps, pero pensados para almacenar información sensible, como contraseñas, tokens de OAuth y claves ssh. Por defecto, Kubernetes almacena los Secrets con codificación base64, pero también ofrece mecanismos más seguros.
- **Nodes:** una máquina de trabajo en Kubernetes. Un nodo puede ser una VM o una máquina física. Cada nodo contiene los servicios necesarios para ejecutar Pods (Kubelet, Kube-proxy, Container Runtime) y es gestionado por el plano de control.
- **Cluster:** un conjunto de nodos (máquinas de trabajo) que ejecutan aplicaciones en contenedores gestionadas por el plano de control.

## Casos de uso comunes

Kubernetes es versátil y se usa en diversos escenarios:

- **Arquitectura de microservicios:** ideal para desplegar y gestionar aplicaciones compuestas por muchos servicios pequeños e independientes.
- **Integración continua/Despliegue continuo (CI/CD):** automatiza el pipeline de compilación, pruebas y despliegue de las aplicaciones.
- **Procesamiento por lotes:** gestiona de forma eficiente trabajos por lotes a gran escala y tareas de procesamiento de datos.
- **Despliegues híbridos y multinube:** ofrece una plataforma consistente para desplegar aplicaciones en distintos proveedores de nube e infraestructura local (on-premises).
- **Aplicaciones con estado:** gracias a funciones como StatefulSets y Persistent Volumes, Kubernetes puede ejecutar de forma confiable bases de datos y otras cargas de trabajo con estado.

## Primeros pasos

Para empezar a experimentar con Kubernetes, puedes usar herramientas diseñadas para el desarrollo local o aprovechar las ofertas de los proveedores de nube:

- **Minikube:** ejecuta un clúster de Kubernetes de un solo nodo dentro de una VM en tu máquina local. Excelente para aprender y desarrollar.
- **Kind (Kubernetes in Docker):** usa contenedores Docker como "nodos" para ejecutar clústeres locales de Kubernetes. Arranca más rápido que Minikube en algunos casos de uso.
- **k3s:** una distribución de Kubernetes ligera y certificada. Fácil de instalar, usa la mitad de la memoria y todo cabe en un binario de menos de 100 MB. Ideal para edge, IoT y CI.
- **MicroK8s:** un Kubernetes de producción mínimo y de bajo mantenimiento, para desarrolladores, la nube, clústeres, estaciones de trabajo, Edge e IoT.
- **Servicios de proveedores de nube:** los servicios gestionados de Kubernetes abstraen gran parte de la gestión de la infraestructura subyacente. Entre las opciones populares están:
  - Google Kubernetes Engine (GKE)
  - Amazon Elastic Kubernetes Service (EKS)
  - Azure Kubernetes Service (AKS)

## Ejemplo: desplegar una aplicación Flask sencilla

Ilustremos los conceptos de Kubernetes con un ejemplo sencillo: el despliegue de una aplicación web básica con Flask.

### 1. La aplicación Flask (`app.py`)

```python
from flask import Flask
app = Flask(__name__)

@app.route('/')
def hello_world():
    return 'Hello from Kubernetes!'

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000)
```

### 2. Requisitos (`requirements.txt`)

```bash
Flask
```

### 3. Dockerfile

Este archivo define cómo construir una imagen de contenedor para nuestra aplicación.

```dockerfile
# Use an official Python runtime as a parent image
FROM python:3.9-slim

# Set the working directory in the container
WORKDIR /app

# Copy the requirements file into the container at /app
COPY requirements.txt .

# Install any needed packages specified in requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copy the current directory contents into the container at /app
COPY . .

# Make port 5000 available to the world outside this container
EXPOSE 5000

# Define environment variable
ENV NAME World

# Run app.py when the container launches
CMD ["python", "app.py"]
```

*Construye esta imagen y súbela a un registro de contenedores (como Docker Hub, GCR o ECR). Supongamos que la imagen está etiquetada como `your-registry/flask-hello-k8s:v1`.*

**4. Deployment de Kubernetes (`flask-deployment.yaml`)**

Esto le indica a Kubernetes cómo ejecutar nuestra aplicación, garantizando que siempre haya en ejecución un número determinado de réplicas (Pods).

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: flask-app-deployment
  labels:
    app: flask-hello
spec:
  replicas: 3 # Run 3 instances of our app
  selector:
    matchLabels:
      app: flask-hello
  template:
    metadata:
      labels:
        app: flask-hello
    spec:
      containers:
      - name: flask-hello-k8s
        image: your-registry/flask-hello-k8s:v1 # Replace with your image path
        ports:
        - containerPort: 5000
```

### 5. Service de Kubernetes (`flask-service.yaml`)

Esto expone nuestro Deployment como un servicio de red, proporcionando una dirección IP estable y balanceando el tráfico entre los Pods.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: flask-app-service
spec:
  selector:
    app: flask-hello # Selects Pods with the label 'app: flask-hello'
  ports:
    - protocol: TCP
      port: 80       # Port accessible outside the cluster (if using LoadBalancer)
      targetPort: 5000 # Port the container is listening on
  type: LoadBalancer # Or ClusterIP/NodePort depending on how you want to expose it
```

### 6. Despliegue

Aplica estas configuraciones a tu clúster:

```bash
kubectl apply -f flask-deployment.yaml
kubectl apply -f flask-service.yaml
```

Kubernetes creará ahora el Deployment, que a su vez crea los Pods que ejecutan tu aplicación Flask. El Service proporcionará una forma de acceder a la aplicación, a menudo mediante una dirección IP externa si usas `type: LoadBalancer` en un proveedor de nube.

Este ejemplo muestra cómo Kubernetes toma una aplicación en contenedores y gestiona su despliegue, su escalado (mediante `replicas`) y su exposición en la red.

## Desafíos y consideraciones

Aunque es muy potente, adoptar Kubernetes conlleva sus propios desafíos:

- **Complejidad:** Kubernetes tiene muchos componentes y conceptos, lo que implica una curva de aprendizaje pronunciada.
- **Carga operativa:** gestionar, monitorear y actualizar un clúster de Kubernetes requiere experiencia y recursos dedicados, aunque los servicios gestionados alivian esto considerablemente.
- **Gestión de costos:** ejecutar clústeres, especialmente en proveedores de nube, puede volverse costoso si no se monitorea adecuadamente y no se optimiza el uso de recursos.
- **Seguridad:** proteger un clúster de Kubernetes implica configurar políticas de red, RBAC, gestión de secretos y más, lo que requiere una planificación cuidadosa.

## Conclusión

Kubernetes ha cambiado radicalmente la forma en que desplegamos y gestionamos aplicaciones, y se ha convertido en el estándar de facto para la orquestación de contenedores. Su capacidad para automatizar el escalado, el despliegue y la gestión lo hace indispensable para las aplicaciones modernas nativas de la nube. Aunque la curva de aprendizaje inicial y los aspectos operativos pueden ser desafiantes, los beneficios en términos de resiliencia, escalabilidad y eficiencia son considerables. Esta introducción cubre los elementos fundamentales; profundizar en redes, seguridad, almacenamiento y controladores específicos mejorará aún más tu capacidad para aprovechar K8s de forma eficaz.

## Recursos

- [Documentación oficial de Kubernetes](https://kubernetes.io/docs/)
- [Descripción general de los conceptos de Kubernetes](https://kubernetes.io/docs/concepts/)
- [Tareas de Kubernetes: operaciones comunes](https://kubernetes.io/docs/tasks/)
- [Tutorial interactivo de conceptos básicos de Kubernetes](https://kubernetes.io/docs/tutorials/kubernetes-basics/)
- [Minikube: Kubernetes local](https://minikube.sigs.k8s.io/docs/start/)
- [Kind: Kubernetes en Docker](https://kind.sigs.k8s.io/)
- [Katacoda: plataforma de aprendizaje interactivo para Kubernetes](https://www.katacoda.com/courses/kubernetes)
