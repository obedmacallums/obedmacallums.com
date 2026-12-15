---
author: Obed Macallums
pubDatetime: 2026-02-18T10:00:00Z
title: "Gaussian Splatting vs. fotogrametria tradicional"
featured: false
draft: false
tags:
  - 3d
  - gaussian-splatting
  - photogrammetry
  - point-cloud
  - computer-vision
description: "Uma comparação técnica entre o 3D Gaussian Splatting e a fotogrametria tradicional. Ambas as técnicas reconstroem cenas 3D a partir de fotografias, mas diferem fundamentalmente em sua abordagem, pontos fortes e casos de uso ideais."
translationOf: "gaussian-splatting-vs-traditional-photogrammetry"
sourceHash: "9630b9159bac5a7f00a2989f3f86d43c3a3f4fdf9ef923c91e0e226bafe68a5a"
translatedAt: "2026-12-15T01:51:35.768Z"
---

As duas técnicas compartilham o mesmo objetivo: reconstruir uma representação 3D de uma cena a partir de fotografias. A diferença está em como elas chegam lá.

## Índice

## Fotogrametria tradicional

A fotogrametria tradicional se baseia em um pipeline de múltiplas etapas bem definido. O processo começa com o **Structure from Motion (SfM)**, que analisa um conjunto de fotografias sobrepostas para identificar pontos característicos comuns entre as imagens. Acompanhando como essas características se deslocam entre os pontos de vista, o algoritmo estima simultaneamente a posição 3D de cada característica e a posição e orientação de cada câmera. O resultado é uma **nuvem de pontos esparsa** — um esqueleto aproximado da geometria da cena, junto com os parâmetros calibrados das câmeras.

A partir daí, entra em cena o **Multi-View Stereo (MVS)**. Usando as câmeras calibradas, ele faz a correspondência densa entre todos os pares de imagens para produzir uma nuvem de pontos muito mais densa, que captura detalhes finos da superfície. Essa nuvem densa é então convertida em uma **malha poligonal** por meio de algoritmos de reconstrução de superfície, como a reconstrução de Poisson ou a triangulação de Delaunay. Por fim, as fotografias originais são projetadas sobre a malha para gerar uma **textura** fotorrealista, concluindo a reconstrução.

Esse pipeline é robusto e reproduzível, e seus resultados podem ser usados diretamente em ferramentas padrão da indústria. No entanto, ele tem limitações importantes:

- **Tempo de processamento**: a densificação e a geração de malha são computacionalmente caras, especialmente para grandes cenas externas ou capturas em alta resolução. Processamentos de várias horas são comuns.
- **Superfícies reflexivas**: materiais especulares quebram as premissas de consistência fotométrica das quais o MVS depende, gerando buracos ou ruído nessas áreas.
- **Elementos finos ou translúcidos**: estruturas finas como vegetação, fios de energia ou vidro não têm textura suficiente para uma correspondência de características confiável, o que torna difícil ou impossível reconstruí-las fielmente.

Apesar desses desafios, a fotogrametria é uma tecnologia madura, apoiada por décadas de desenvolvimento, com amplo suporte de software (Agisoft Metashape, RealityCapture, OpenMVG/OpenMVS, COLMAP) e uma grande base de usuários em topografia, arquitetura, arqueologia e engenharia.

## 3D Gaussian Splatting

O **3D Gaussian Splatting (3DGS)**, apresentado por Kerbl et al. em 2023, adota uma abordagem fundamentalmente diferente. Em vez de construir uma malha explícita, ele representa a cena como uma coleção de milhões de gaussianas 3D semitransparentes — primitivas volumétricas, cada uma definida por um pequeno conjunto de parâmetros aprendíveis:

- **Posição** (média): onde a gaussiana está localizada no espaço 3D.
- **Covariância** (escala + rotação): a forma e a orientação do elipsoide, permitindo que as gaussianas se estiquem ao longo das superfícies ou preencham regiões volumétricas.
- **Opacidade**: o quão transparente ou opaca a gaussiana é.
- **Cor**: codificada como coeficientes de **harmônicos esféricos**, o que permite uma aparência dependente do ponto de vista — a mesma gaussiana pode parecer diferente conforme o ângulo de visão, capturando naturalmente reflexos especulares e iridescência.

O método normalmente é inicializado a partir de uma nuvem de pontos, que na maioria das vezes é a saída esparsa do SfM, mas também pode vir de um **sensor LiDAR**. Usar LiDAR na inicialização fornece um ponto de partida mais denso e geometricamente mais preciso, o que pode acelerar a convergência e melhorar a qualidade da reconstrução em áreas difíceis de reconstruir apenas a partir de imagens. Após a inicialização, o método executa um loop iterativo de **otimização baseada em gradiente**. A cada passo, todas as gaussianas são rasterizadas em uma imagem 2D a partir de um ponto de vista de treinamento conhecido, usando um renderizador diferenciável baseado em tiles. A diferença em nível de pixel entre essa imagem renderizada e a fotografia original é usada para calcular gradientes, que atualizam todos os parâmetros das gaussianas simultaneamente via backpropagation.

Durante o treinamento, um mecanismo de **controle adaptativo de densidade** periodicamente divide gaussianas que cobrem regiões grandes (para adicionar detalhes) e remove gaussianas com opacidade próxima de zero (para reduzir redundância). Isso mantém a representação ao mesmo tempo precisa e eficiente.

A principal consequência desse design é a **síntese de novas vistas em tempo real**: depois de treinada, a cena pode ser renderizada a dezenas de quadros por segundo rasterizando as gaussianas ordenadas com alpha compositing — sem ray marching, sem inferência de rede neural no momento da renderização. Isso torna o 3DGS especialmente atraente para visualização interativa, produção virtual e experiências imersivas. Ele também lida com fenômenos visuais complexos, como reflexos e semitransparência, de forma mais elegante do que a texturização baseada em malhas, já que a opacidade e a cor dependente do ponto de vista são propriedades de primeira classe da representação.

### Formatos de armazenamento e distribuição

Um desafio prático do 3DGS é o tamanho dos arquivos: uma cena com milhões de gaussianas armazenada como um arquivo `.ply` padrão pode facilmente chegar a centenas de megabytes. Isso impulsionou uma onda de formatos comprimidos projetados para armazenamento eficiente e distribuição na web:

- **Compressed PLY**: uma variante quantizada simples do formato padrão, que oferece uma redução de tamanho modesta.
- **SPZ** (com código aberto liberado pela Niantic): um formato binário mais agressivo, cerca de 10× menor que o PLY.
- **SOG** (Spatially Ordered Gaussians, da PlayCanvas): codifica os parâmetros das gaussianas como imagens WebP dentro de um arquivo ZIP, alcançando compressão de 15–20×. Projetado especificamente para distribuição na web.

O ecossistema caminha para a padronização: em 2025, o Khronos e o OGC anunciaram uma proposta para integrar os Gaussian Splats ao padrão **glTF**, o que os tornaria um formato de ativo 3D interoperável de primeira classe entre engines e ferramentas.

### Além das cenas estáticas

A técnica também foi além da reconstrução estática. O **4D Gaussian Splatting** estende a representação para lidar com cenas dinâmicas — cada gaussiana pode mudar seus parâmetros ao longo do tempo, permitindo capturar objetos em movimento com taxas de quadros em tempo real. Isso abre portas para aplicações em transmissões esportivas, vídeo volumétrico e dublês digitais para produção de cinema.

## Precisão geométrica

É aqui que a fotogrametria ainda mantém uma vantagem clara.

A fotogrametria constrói a geometria por meio de **triangulação** — um processo com base matemática, vinculado à geometria física real da cena. As malhas e nuvens de pontos resultantes têm precisão métrica que pode ser usada diretamente para medições, exportação para CAD ou integração em fluxos de trabalho de GIS/BIM.

O 3DGS otimiza para **fidelidade visual**, não para precisão geométrica. As gaussianas são posicionadas para minimizar o erro de renderização a partir de pontos de vista conhecidos, o que não garante que elas correspondam com precisão à geometria real da superfície. Isso torna o 3DGS menos adequado para aplicações em que medições precisas ou geometria limpa são necessárias.

| Critério | Fotogrametria | 3D Gaussian Splatting |
| --- | --- | --- |
| Precisão geométrica | Alta | Moderada |
| Renderização em tempo real | Não | Sim |
| Superfícies reflexivas | Difícil | Melhor tratadas |
| Detalhes finos/translúcidos | Difícil | Melhor tratados |
| Integração com CAD/GIS/BIM | Nativa | Limitada |
| Tempo de processamento | Longo | Mais rápido |

## Avanços recentes no 3DGS

Desde sua introdução em 2023, o 3DGS evoluiu rapidamente em várias frentes.

**Extração de geometria.** Uma das principais fraquezas do método original era a falta de uma geometria limpa e utilizável. Dois artigos notáveis atacam isso diretamente. O **2DGS** (SIGGRAPH 2024) substitui as gaussianas volumétricas 3D por discos planos 2D que se alinham naturalmente às superfícies, permitindo a extração precisa de malhas com muito menos ruído. O **SuGaR** (CVPR 2024) mantém as gaussianas 3D padrão, mas adiciona um termo de regularização que as força a se alinhar à superfície da cena durante o treinamento; em seguida, extrai uma malha via reconstrução de Poisson e, opcionalmente, vincula novas gaussianas aos triângulos para uma renderização de alta qualidade — tornando a cena editável e animável.

**Renderização em larga escala.** O **FlashGS** (CVPR 2025) reformulou o pipeline de rasterização para manter desempenho em tempo real em grandes cenas externas com resolução 4K. O **Voyager** segue outro caminho: uma arquitetura cloud-client que transmite apenas as gaussianas visíveis a partir do ponto de vista atual, alcançando uma redução de dados de mais de 100× para experiências móveis em escala de cidade.

**Integração com modelos generativos.** Métodos como **PSHuman** e **PARTE** combinam o 3DGS com modelos de difusão para inferir regiões ocluídas e melhorar o detalhe geométrico, algo especialmente útil na reconstrução de pessoas, em que a cobertura completa a partir de fotos raramente é possível.

**Padronização.** Em agosto de 2025, o Khronos e o OGC anunciaram uma proposta para adicionar os Gaussian Splats ao ecossistema **glTF**, sinalizando a transição de artefato de pesquisa para formato de intercâmbio pronto para produção.

## O que vem a seguir?

Será que em breve teremos um único método que entregue qualidade visual e precisão geométrica ao mesmo tempo?

A trajetória sugere uma convergência, mas ainda não chegamos lá. Por enquanto, a escolha entre as técnicas depende da aplicação:

- **Medição, engenharia ou fluxos de trabalho de GIS** — a fotogrametria continua sendo a ferramenta certa.
- **Visualização, produção virtual ou renderização em tempo real** — o 3DGS oferece uma alternativa atraente.

Os desenvolvimentos mais interessantes podem vir de pipelines híbridos que usam o rigor geométrico da fotogrametria como inicialização ou restrição para a otimização baseada em gaussianas.

## Conclusão

O Gaussian Splatting e a fotogrametria tradicional são tecnologias complementares, e não concorrentes. Cada uma se destaca onde a outra tem dificuldades. Entender suas diferenças fundamentais — geometria baseada em triangulação versus representações gaussianas otimizadas visualmente — é essencial para escolher a abordagem certa e para antecipar para onde a área está caminhando.
