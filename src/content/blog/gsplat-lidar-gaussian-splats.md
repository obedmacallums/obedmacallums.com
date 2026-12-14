---
author: Obed Macallums
pubDatetime: 2026-12-08T01:33:46Z
title: "Training Gaussian Splats from LiDAR with gsplat"
slug: gsplat-lidar-gaussian-splats
featured: false
draft: false
tags:
  - gaussian-splatting
  - lidar
  - 3d
  - pytorch
  - point-cloud
description: Initialize 3D Gaussian splats from a colorized LiDAR point cloud and train them with gsplat. Load and recenter a LAS/LAZ file, build Gaussians from the points, supervise training with photos and projected LiDAR depth, export a standard Gaussian PLY, and render the result in Open3D. Also covers the new LiDAR rasterization work on gsplat's main branch.
---

Most 3D Gaussian Splatting pipelines start from the sparse point cloud that COLMAP produces. If you already have a **LiDAR scan** of the site, you have something much better: millions of metrically accurate points in a known coordinate system. In this tutorial we use that scan as the starting point for a Gaussian splat scene. We train it with [gsplat](https://github.com/nerfstudio-project/gsplat), a CUDA library for Gaussian rasterization from the Nerfstudio team, and supervise it with both photos and LiDAR depth. At the end we export a standard Gaussian PLY and open it in Open3D.

## Table of Contents

## Why Initialize Splats from LiDAR?

In [Gaussian Splatting vs. Traditional Photogrammetry](/posts/gaussian-splatting-vs-traditional-photogrammetry/) we saw that 3DGS optimizes a set of anisotropic Gaussians, starting from an initial point cloud. Where that point cloud comes from matters a lot:

- **Geometry**: SfM points are sparse and cluster around textured areas. LiDAR covers white walls, roads and shadows just as well, so fewer Gaussians need to be created from nothing during densification.
- **Scale**: a COLMAP reconstruction has an arbitrary scale and orientation. A LiDAR scan is metric and georeferenced, so the trained scene inherits real-world units.
- **Depth supervision**: the same scan can be projected into every camera to produce sparse depth maps. A depth loss then stops the optimizer from "painting" the background onto floaters in front of the cameras.

The trade-off is that you need **camera poses in the same coordinate system as the scan**. Mobile mapping systems and backpacks with a calibrated camera rig provide these directly. Otherwise you have to align a photogrammetric reconstruction to the scan first, for example with the techniques from [Point Cloud Registration with Open3D](/posts/point-cloud-registration-open3d/).

## What gsplat Provides

gsplat is a library, not an application. Its main building blocks are:

- `gsplat.rasterization`: a differentiable rasterizer. It takes Gaussian means, quaternions, scales, opacities and colors (or SH coefficients) plus camera matrices, and returns rendered images, alphas and a `meta` dictionary.
- `gsplat.DefaultStrategy`: the adaptive density control of the original 3DGS paper (clone, split, prune and opacity reset), packaged as hooks you call around `backward()`.
- `gsplat.export_splats`: writes the trained parameters to a Gaussian PLY (or `.splat` / compressed PLY) file.

The repository also ships a full `simple_trainer.py` for COLMAP datasets. Here we write a compact training loop by hand instead, because that makes it easy to plug in a LiDAR point cloud and a LiDAR depth loss.

### A Note on the New LiDAR Rasterization

In March 2026 gsplat's `main` branch gained **LiDAR rasterization**: spinning-LiDAR sensor models, rendering through `eval3d`, and depth or hit-distance outputs, with an optional extra installed via `pip install "gsplat[lidar]"`. This makes it possible to render the splat scene _as a LiDAR sensor would see it_ and to train directly against raw LiDAR returns, which is what driving simulators such as SplatAD need.

At the time of writing, this work is **only on `main`**. The latest release on PyPI is still 1.5.3, and the LiDAR API is still changing. This tutorial therefore uses the stable camera rasterizer and uses the LiDAR scan for **initialization and projected depth supervision**. That approach works with the released package and with any scan that has registered photos.

## Requirements and Installation

You need an NVIDIA GPU with CUDA and a PyTorch build that matches your CUDA toolkit. Install PyTorch first, following the selector on pytorch.org, then the rest:

```bash
python -m venv .venv
source .venv/bin/activate
# Install PyTorch for your CUDA version first, then:
pip install gsplat "laspy[lazrs]" numpy scipy pillow torchmetrics "open3d>=0.20"
```

The PyPI package of gsplat compiles its CUDA kernels the first time you import them, which can take a few minutes. Prebuilt wheels for some Python, PyTorch and CUDA combinations are listed in the gsplat README.

Check the installation:

```python
import gsplat
import torch

print("gsplat", gsplat.__version__)
print("CUDA available:", torch.cuda.is_available())
device = torch.device("cuda")
```

## Preparing the Input Data

The tutorial assumes the following layout:

```text
data/
├── scan.laz          # colorized LiDAR point cloud
├── cameras.json      # intrinsics and poses in the scan's CRS
└── images/
    ├── 0000.jpg
    ├── 0001.jpg
    └── ...
```

There is no single standard for camera poses coming from mapping systems, so we use a minimal JSON format. Each frame stores a pinhole intrinsic matrix (for **undistorted** images) and a 4×4 **camera-to-world** matrix in the OpenCV convention (x right, y down, z forward), with the translation in the same CRS as the LAS file:

```json
{
  "frames": [
    {
      "file_path": "0000.jpg",
      "fx": 1450.2,
      "fy": 1450.2,
      "cx": 960.0,
      "cy": 540.0,
      "camera_to_world": [
        [0.0, 0.0, 1.0, 345120.51],
        [-1.0, 0.0, 0.0, 6295410.27],
        [0.0, -1.0, 0.0, 512.84],
        [0.0, 0.0, 0.0, 1.0]
      ]
    }
  ]
}
```

If your poses come from COLMAP or Nerfstudio (OpenGL convention), convert them to this format before you start.

## Loading and Recentering the LiDAR Scan

We read the scan with `laspy`, as in [Introduction to .LAS and .LAZ Point Cloud Formats](/posts/las-laz-format/). Projected coordinates such as UTM have values in the hundreds of thousands or millions of meters. In `float32`, which is what the GPU uses, the spacing between representable values is about 3 cm at 300,000 m and 0.5 m at 6,000,000 m, so we **subtract an offset in float64** first and work in local coordinates:

```python
import json
from pathlib import Path

import laspy
import numpy as np

DATA_DIR = Path("data")
LAS_PATH = DATA_DIR / "scan.laz"
CAMERAS_PATH = DATA_DIR / "cameras.json"
IMAGES_DIR = DATA_DIR / "images"
OUT_DIR = Path("output")
OUT_DIR.mkdir(exist_ok=True)

las = laspy.read(LAS_PATH)
xyz = np.column_stack(
    [np.asarray(las.x), np.asarray(las.y), np.asarray(las.z)]
).astype(np.float64)

offset = xyz.mean(axis=0)  # float64, keep it to go back to the CRS
points_local = (xyz - offset).astype(np.float32)

dims = set(las.point_format.dimension_names)
if {"red", "green", "blue"} <= dims:
    rgb = np.column_stack([las.red, las.green, las.blue]).astype(np.float32)
    # LAS stores 16-bit color, but some writers only use the 0-255 range
    rgb /= 65535.0 if rgb.max() > 255 else 255.0
else:
    # No color: start from gray, the photos will fix it
    rgb = np.full((len(xyz), 3), 0.5, dtype=np.float32)

print(f"{len(points_local):,} points, offset = {offset}")
```

### Voxel Downsampling

A dense scan can have tens of millions of points, many more than you want as initial Gaussians. A voxel grid keeps one averaged point per cell. It is implemented here in plain NumPy, using `np.bincount` to average the points and colors in each voxel:

```python
def voxel_downsample(points, colors, voxel_size):
    keys = np.floor(points / voxel_size).astype(np.int64)
    _, inverse, counts = np.unique(
        keys, axis=0, return_inverse=True, return_counts=True
    )
    inverse = inverse.reshape(-1)  # NumPy 2 may return a 2D array
    n = counts.size
    out_pts = np.empty((n, 3), dtype=np.float64)
    out_rgb = np.empty((n, 3), dtype=np.float64)
    for c in range(3):
        out_pts[:, c] = np.bincount(inverse, weights=points[:, c], minlength=n)
        out_rgb[:, c] = np.bincount(inverse, weights=colors[:, c], minlength=n)
    out_pts /= counts[:, None]
    out_rgb /= counts[:, None]
    return out_pts.astype(np.float32), out_rgb.astype(np.float32)


VOXEL_SIZE = 0.05  # meters
init_points, init_rgb = voxel_downsample(points_local, rgb, VOXEL_SIZE)
print(f"{len(init_points):,} initial Gaussians")
```

A 5 cm voxel is a reasonable start for building-scale scenes. For small objects use a smaller voxel, and for large outdoor areas a larger one. The goal is between a few hundred thousand and a couple of million initial Gaussians.

## Loading Cameras and Images

Each camera pose is moved into the same local frame by subtracting the offset from the camera center, again in float64. gsplat wants **world-to-camera** matrices (`viewmats`), so we invert the pose. Optionally, images are downscaled, and the intrinsics are scaled with them:

```python
import torch
from PIL import Image

DOWNSCALE = 2  # 1 = full resolution

with open(CAMERAS_PATH) as fh:
    frames = json.load(fh)["frames"]

cameras = []
for frame in frames:
    img = Image.open(IMAGES_DIR / frame["file_path"]).convert("RGB")
    width, height = img.width // DOWNSCALE, img.height // DOWNSCALE
    img = img.resize((width, height), Image.BICUBIC)

    c2w = np.asarray(frame["camera_to_world"], dtype=np.float64)
    c2w[:3, 3] -= offset
    w2c = np.linalg.inv(c2w)

    K = np.array(
        [
            [frame["fx"] / DOWNSCALE, 0.0, frame["cx"] / DOWNSCALE],
            [0.0, frame["fy"] / DOWNSCALE, frame["cy"] / DOWNSCALE],
            [0.0, 0.0, 1.0],
        ],
        dtype=np.float32,
    )
    cameras.append(
        {
            "image": torch.from_numpy(np.asarray(img, dtype=np.float32) / 255.0),
            "w2c": torch.from_numpy(w2c.astype(np.float32)),
            "K": torch.from_numpy(K),
            "width": width,
            "height": height,
            "center": c2w[:3, 3],
        }
    )

# Hold out every 8th image for evaluation
test_ids = list(range(0, len(cameras), 8))
train_ids = [i for i in range(len(cameras)) if i not in test_ids]

centers = np.stack([c["center"] for c in cameras])
scene_scale = float(np.linalg.norm(centers - centers.mean(axis=0), axis=1).max() * 1.1)
print(f"{len(train_ids)} train / {len(test_ids)} test views, scene_scale={scene_scale:.2f}")
```

`scene_scale` follows the heuristic in gsplat's `simple_trainer.py`, which takes the radius of the camera positions. It scales the learning rate of the means and the 3D size thresholds of the densification strategy.

## Projecting LiDAR into Sparse Depth Maps

For the depth loss, we project the scan into every training camera. Each point is transformed into camera coordinates, projected with `K`, and written to its pixel. When several points land on the same pixel, `scatter_reduce` with `"amin"` keeps the closest one (a simple z-buffer):

```python
@torch.no_grad()
def lidar_depth_map(points, w2c, K, width, height, min_depth=0.1):
    R, t = w2c[:3, :3], w2c[:3, 3]
    cam = points @ R.T + t
    z = cam[:, 2]
    front = z > min_depth
    cam, z = cam[front], z[front]

    u = torch.floor(K[0, 0] * cam[:, 0] / z + K[0, 2]).long()
    v = torch.floor(K[1, 1] * cam[:, 1] / z + K[1, 2]).long()
    inside = (u >= 0) & (u < width) & (v >= 0) & (v < height)
    u, v, z = u[inside], v[inside], z[inside]

    depth = torch.full((height * width,), float("inf"), device=points.device)
    depth.scatter_reduce_(0, v * width + u, z, reduce="amin")
    depth[torch.isinf(depth)] = 0.0  # 0 = no LiDAR measurement
    return depth.view(height, width)


lidar_points_gpu = torch.from_numpy(points_local).to(device)
for cam in cameras:
    cam["lidar_depth"] = lidar_depth_map(
        lidar_points_gpu, cam["w2c"].to(device), cam["K"].to(device),
        cam["width"], cam["height"],
    ).cpu()

coverage = np.mean([(c["lidar_depth"] > 0).float().mean().item() for c in cameras])
print(f"Average LiDAR pixel coverage: {coverage:.1%}")
del lidar_points_gpu
```

We project the full-resolution scan instead of the downsampled one, so the depth maps are as dense as possible. Keep in mind that this z-buffer works per pixel. Where the projected scan is sparse, a far point can show through a gap between near points, so a few depth samples are wrong at occlusion boundaries. A robust L1 loss with a small weight tolerates this well.

## Initializing Gaussians from the Point Cloud

Now we turn the downsampled points into trainable Gaussian parameters. We follow the conventions of gsplat's trainer, because `DefaultStrategy` and `export_splats` rely on them:

- `means`: the point positions.
- `scales`: stored in **log space**. The initial scale of each Gaussian is the RMS distance to its three nearest neighbors, so neighboring Gaussians overlap slightly.
- `quats`: random quaternions. The rasterizer doesn't require them to be normalized.
- `opacities`: stored as **logits**, initialized to 0.1.
- `sh0` and `shN`: spherical harmonics. The DC term comes from the LiDAR color, and the higher-order terms start at zero.

```python
from scipy.spatial import cKDTree

SH_DEGREE = 3
SH_C0 = 0.28209479177387814  # zeroth-order SH basis constant


def rgb_to_sh(rgb):
    return (rgb - 0.5) / SH_C0


tree = cKDTree(init_points)
knn_dists, _ = tree.query(init_points, k=4)  # first neighbor is the point itself
dist_avg = np.sqrt((knn_dists[:, 1:] ** 2).mean(axis=1))
dist_avg = np.clip(dist_avg, 1e-4, None)

n = len(init_points)
sh = torch.zeros((n, (SH_DEGREE + 1) ** 2, 3))
sh[:, 0, :] = rgb_to_sh(torch.from_numpy(init_rgb))

params = torch.nn.ParameterDict(
    {
        "means": torch.nn.Parameter(torch.from_numpy(init_points)),
        "scales": torch.nn.Parameter(
            torch.log(torch.from_numpy(dist_avg).float()).unsqueeze(-1).repeat(1, 3)
        ),
        "quats": torch.nn.Parameter(torch.rand((n, 4))),
        "opacities": torch.nn.Parameter(torch.logit(torch.full((n,), 0.1))),
        "sh0": torch.nn.Parameter(sh[:, :1, :].clone()),
        "shN": torch.nn.Parameter(sh[:, 1:, :].clone()),
    }
).to(device)
```

`DefaultStrategy` clones, splits and prunes Gaussians by **replacing** the tensors in `params` and the matching optimizer state. That's why it expects one optimizer per parameter, with exactly one parameter group each and the same keys as `params`. The learning rates are the defaults of `simple_trainer.py`, and the learning rate of the means is multiplied by `scene_scale`:

```python
LEARNING_RATES = {
    "means": 1.6e-4 * scene_scale,
    "scales": 5e-3,
    "quats": 1e-3,
    "opacities": 5e-2,
    "sh0": 2.5e-3,
    "shN": 2.5e-3 / 20,
}

optimizers = {
    name: torch.optim.Adam(
        [{"params": params[name], "lr": lr, "name": name}], eps=1e-15
    )
    for name, lr in LEARNING_RATES.items()
}
```

## Rendering with gsplat

The render function converts the stored parameters into what `rasterization` expects: real scales (`exp`), opacities in `[0, 1]` (`sigmoid`) and SH coefficients of shape `[N, K, 3]`. With `render_mode="RGB+ED"`, the output has four channels: RGB and the **expected depth**, which is normalized by the accumulated alpha. That is the z-depth in camera space, the same quantity as our LiDAR depth maps.

```python
from gsplat import DefaultStrategy, export_splats, rasterization


def render(cam, sh_degree):
    renders, alphas, info = rasterization(
        means=params["means"],
        quats=params["quats"],
        scales=torch.exp(params["scales"]),
        opacities=torch.sigmoid(params["opacities"]),
        colors=torch.cat([params["sh0"], params["shN"]], dim=1),
        viewmats=cam["w2c"][None].to(device),  # [1, 4, 4]
        Ks=cam["K"][None].to(device),  # [1, 3, 3]
        width=cam["width"],
        height=cam["height"],
        sh_degree=sh_degree,
        packed=False,
        render_mode="RGB+ED",
    )
    # renders: [1, H, W, 4], alphas: [1, H, W, 1]
    return renders[0, ..., :3], renders[0, ..., 3], info
```

We pass `packed=False` here and must pass the same value to the strategy later, because the shape of the intermediate results in `info` depends on it.

## The Training Loop

The loss combines three terms:

1. **L1** between the rendered and the real image.
2. **D-SSIM** (`1 - SSIM`), weighted 0.2 as in the original 3DGS paper. We use `torchmetrics` for SSIM.
3. **LiDAR depth L1**, evaluated only at pixels with a LiDAR measurement and divided by `scene_scale` to make it unitless.

The density control hooks wrap the backward pass. `step_pre_backward` calls `retain_grad()` on the 2D means in `info`, so their gradients can be accumulated. `step_post_backward` reads those gradients and decides which Gaussians to clone, split or prune:

```python
import random

from torchmetrics.image import StructuralSimilarityIndexMeasure

MAX_STEPS = 30_000
SSIM_LAMBDA = 0.2
DEPTH_LAMBDA = 0.1
SH_DEGREE_INTERVAL = 1000  # enable one more SH band every N steps

ssim = StructuralSimilarityIndexMeasure(data_range=1.0).to(device)

strategy = DefaultStrategy(refine_stop_iter=15_000, verbose=True)
strategy.check_sanity(params, optimizers)
strategy_state = strategy.initialize_state(scene_scale=scene_scale)

# The means learning rate decays to 1% of its initial value, as in simple_trainer.py
means_scheduler = torch.optim.lr_scheduler.ExponentialLR(
    optimizers["means"], gamma=0.01 ** (1.0 / MAX_STEPS)
)

for step in range(MAX_STEPS):
    cam = cameras[random.choice(train_ids)]
    gt = cam["image"].to(device)  # [H, W, 3]
    lidar_depth = cam["lidar_depth"].to(device)  # [H, W]

    sh_degree = min(step // SH_DEGREE_INTERVAL, SH_DEGREE)
    rgb, depth, info = render(cam, sh_degree)

    strategy.step_pre_backward(params, optimizers, strategy_state, step, info)

    l1 = (rgb - gt).abs().mean()
    ssim_val = ssim(rgb.permute(2, 0, 1)[None], gt.permute(2, 0, 1)[None])
    loss = (1.0 - SSIM_LAMBDA) * l1 + SSIM_LAMBDA * (1.0 - ssim_val)

    valid = lidar_depth > 0
    if valid.any():
        depth_l1 = (depth[valid] - lidar_depth[valid]).abs().mean() / scene_scale
        loss = loss + DEPTH_LAMBDA * depth_l1

    loss.backward()
    for opt in optimizers.values():
        opt.step()
        opt.zero_grad(set_to_none=True)
    means_scheduler.step()

    strategy.step_post_backward(
        params, optimizers, strategy_state, step, info, packed=False
    )

    if step % 1000 == 0:
        print(
            f"step {step:6d} | loss {loss.item():.4f} | "
            f"gaussians {len(params['means']):,}"
        )
```

A few notes about this loop:

- The order matters. The optimizers step **before** `step_post_backward`, which is the same order as gsplat's trainer, so the strategy sees the updated parameters and can resize their optimizer state.
- The scheduler keeps working after densification, because the strategy swaps the tensors **inside** the existing optimizers instead of creating new optimizers.
- `DefaultStrategy` refines between steps 500 and 15,000 by default. We set `refine_stop_iter` explicitly so it's easy to shorten for quick experiments. If you lower `MAX_STEPS`, lower it too.
- With an outdoor LiDAR scan, the number of Gaussians can grow fast. If you run out of GPU memory, increase `VOXEL_SIZE`, use `DOWNSCALE = 4` or raise `grow_grad2d` in `DefaultStrategy`.

### Evaluating on Held-Out Views

PSNR on the views we left out of training tells you whether the scene generalizes, or whether it only memorized the training photos:

```python
@torch.no_grad()
def evaluate(ids):
    psnrs = []
    for i in ids:
        rgb, _, _ = render(cameras[i], SH_DEGREE)
        gt = cameras[i]["image"].to(device)
        mse = ((rgb.clamp(0.0, 1.0) - gt) ** 2).mean()
        psnrs.append((-10.0 * torch.log10(mse)).item())
    return float(np.mean(psnrs))


print(f"Test PSNR: {evaluate(test_ids):.2f} dB")
```

A useful experiment is to train the same scene twice, once with `DEPTH_LAMBDA = 0.0` and once with depth supervision, and to compare the test PSNR and the number of floaters. Depth supervision usually helps most when the cameras only cover the scene from a narrow corridor, as with vehicle-mounted cameras, where photometric loss alone leaves depth ambiguous.

## Exporting a Gaussian PLY

`export_splats` writes the parameters in the layout of the reference 3DGS implementation: `x, y, z`, `f_dc_*`, `f_rest_*`, `opacity`, `scale_*` and `rot_*`. It expects the **raw stored values**, meaning log-scales and logit opacities, which is exactly what is in `params`. We normalize the quaternions before writing, because many viewers assume unit quaternions:

```python
import torch.nn.functional as F

with torch.no_grad():
    export_splats(
        means=params["means"],
        scales=params["scales"],
        quats=F.normalize(params["quats"], dim=-1),
        opacities=params["opacities"],
        sh0=params["sh0"],
        shN=params["shN"],
        format="ply",
        save_to=str(OUT_DIR / "splats.ply"),
    )

# The scene is in local coordinates: keep the offset to georeference it
with open(OUT_DIR / "offset.json", "w") as fh:
    json.dump({"offset": offset.tolist()}, fh)
```

The PLY is stored in float32 and in **local** coordinates, for the same precision reasons discussed earlier. Keep `offset.json` next to it. To place the splats back in the LiDAR CRS, add the offset in software that works in double precision, or as a translation on the scene node in your viewer.

`export_splats` also supports `format="splat"` and `format="ply_compressed"`. Keep in mind that `.splat` drops the higher-order SH coefficients.

## Viewing the Result in Open3D

As shown in [Rendering 3D Gaussian Splats in Open3D 0.20](/posts/open3d-gaussian-splat-rendering/), Open3D 0.20 can render Gaussian PLY files directly. We can display the trained splats next to the original LiDAR scan, both in the same local frame:

```python
import open3d as o3d

splats = o3d.t.io.read_point_cloud(str(OUT_DIR / "splats.ply"))
print("Trained splats:", len(splats.point.positions))

splat_mat = o3d.visualization.rendering.MaterialRecord()
splat_mat.shader = "gaussianSplat"

# Show the scan next to the splats, shifted along x by the scene width
# plus a 2 m gap so they don't overlap
x_extent = float(init_points[:, 0].max() - init_points[:, 0].min())
scan = o3d.geometry.PointCloud()
scan.points = o3d.utility.Vector3dVector(init_points.astype(np.float64))
scan.colors = o3d.utility.Vector3dVector(init_rgb.astype(np.float64))
scan.translate([x_extent + 2.0, 0.0, 0.0])

o3d.visualization.draw(
    [
        {"name": "splats", "geometry": splats, "material": splat_mat},
        {"name": "lidar", "geometry": scan},
    ],
    title="Gaussian splats trained from LiDAR",
    show_ui=True,
    show_skybox=False,
    bg_color=(0.0, 0.0, 0.0, 1.0),
)
```

Since the scene is metric and Z-up (like most LiDAR CRSs), no 180° flip is needed, unlike scenes trained from COLMAP poses. If your camera navigation feels odd, remember that Open3D's default up vector is +Y.

## Practical Tips

- **Check alignment first.** Before training, overlay the projected LiDAR depth on a few images. If the edges don't line up, the problem is in the poses, intrinsics or time synchronization, and no amount of training will fix it.
- **Clean the scan.** Remove moving objects (pedestrians, cars) and noise before initialization. Classification codes are handy here: for example, keep only ground, building and vegetation classes with a PDAL pipeline, as shown in [Processing Point Clouds with PDAL](/posts/pdal-point-clouds/).
- **Undistort images.** The pinhole model above assumes undistorted images. gsplat also supports distorted camera models through 3DGUT (`with_ut=True` and the distortion coefficient arguments of `rasterization`), but undistorting up front is simpler.
- **Watch the sky.** LiDAR has no returns from the sky, so depth supervision doesn't constrain it. Large background Gaussians or a sky mask are common solutions.
- **Start small.** Train on a cropped area and `DOWNSCALE = 4` for a few thousand steps to check the whole pipeline before launching a full 30k-step run.

## Conclusion

A LiDAR scan is an excellent starting point for Gaussian splatting. It gives a dense, metric, georeferenced initialization and an independent source of depth that keeps the optimization honest. With gsplat's building blocks (`rasterization`, `DefaultStrategy` and `export_splats`), the whole pipeline fits in a few hundred lines of PyTorch: recenter and downsample the scan, build Gaussians from it, project it into each camera for depth supervision, train, export a standard PLY, and inspect the result in Open3D next to the original points. When the LiDAR rasterizer on gsplat's `main` branch reaches a release, the next step is to replace the projected depth maps with rendering of the sensor's own beams. The initialization and export steps from this tutorial stay the same.

## References

- [gsplat repository](https://github.com/nerfstudio-project/gsplat)
- [gsplat documentation](https://docs.gsplat.studio/)
- [gsplat releases](https://github.com/nerfstudio-project/gsplat/releases)
- [gsplat simple_trainer.py example](https://github.com/nerfstudio-project/gsplat/blob/main/examples/simple_trainer.py)
- [SplatAD: Real-Time Lidar and Camera Rendering with 3D Gaussian Splatting for Autonomous Driving](https://arxiv.org/abs/2411.16816)
- [laspy documentation](https://laspy.readthedocs.io/)
- [3D Gaussian Splatting in Open3D (official tutorial)](https://www.open3d.org/docs/latest/tutorial/visualization/gaussian_splatting.html)
