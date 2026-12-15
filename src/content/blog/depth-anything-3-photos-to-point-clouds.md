---
author: Obed Macallums
pubDatetime: 2026-12-15T14:58:32Z
title: "Feed-Forward 3D Reconstruction with Depth Anything 3: From Photos to Point Clouds"
slug: depth-anything-3-photos-to-point-clouds
featured: false
draft: false
tags:
  - 3d
  - point-clouds
  - deep-learning
  - pytorch
  - photogrammetry
description:
  Run Depth Anything 3 on a set of photos to get depth maps, camera poses and a fused point cloud in a single forward pass. Export the result to PLY with Open3D, then align it to a LiDAR scan to measure its error and see how it compares with photogrammetry.
---

For decades, turning photos into 3D meant running **Structure from Motion (SfM)** and **Multi-View Stereo (MVS)**: detect features, match them, triangulate, bundle-adjust, then densify. A new family of **feed-forward** models skips most of that. You give a transformer a set of images, and one forward pass returns per-view depth maps and camera poses. **Depth Anything 3 (DA3)**, from ByteDance Seed, is one of the strongest of these models. In this tutorial we run DA3 on a photo set, fuse its outputs into a colored point cloud, export it to PLY, and align it to a LiDAR scan to see how accurate it really is.

## Table of Contents

## What Is Feed-Forward Reconstruction?

The classic pipeline, which we covered in [Gaussian Splatting vs. Traditional Photogrammetry](/posts/gaussian-splatting-vs-traditional-photogrammetry/), is iterative and optimization-heavy. Each stage depends on the previous one: if feature matching fails on a white wall or a reflective window, the cameras for those views are never registered, and everything downstream suffers.

Feed-forward models learn the whole mapping from pixels to geometry. Models such as VGGT and DA3 take N images at once and predict, for every view:

- a **depth map** (distance along the camera's viewing axis for each pixel),
- a **confidence map** for that depth,
- the camera **extrinsics** (pose) and **intrinsics** (focal length and principal point).

Because the depth maps and poses are predicted jointly, they are consistent with each other. You can back-project every pixel into a shared world frame and get a dense point cloud directly, with no MVS stage. A scene that takes an hour in a classic pipeline can be processed in seconds on a GPU.

The trade-off is that you are trusting a neural network's guess instead of a geometric solution. That is why the second half of this post measures the result against LiDAR.

## How Depth Anything 3 Works

The [DA3 paper](https://arxiv.org/abs/2511.10647) makes two design claims:

- **A plain transformer is enough.** The backbone is a standard DINOv2-style vision transformer, with no special 3D architecture. Tokens from all views attend to each other so the model can reason across images.
- **A single depth-ray target.** Instead of training many separate heads (point maps, poses, depth, etc.), DA3 predicts depth plus a per-pixel ray. Camera poses can be derived from these rays, or from a lightweight camera head.

The authors report that DA3 beats VGGT on camera pose and multi-view geometry benchmarks and beats Depth Anything 2 on monocular depth. Those are the authors' numbers; we will run our own small check later.

### Choosing a Model

The repository ships several checkpoints on Hugging Face. The ones that matter for multi-view reconstruction are:

| Model | Params | Output scale | License |
| --- | --- | --- | --- |
| `DA3NESTED-GIANT-LARGE-1.1` | 1.40B | Metric (meters) | CC BY-NC 4.0 |
| `DA3-GIANT-1.1` | 1.15B | Relative | CC BY-NC 4.0 |
| `DA3-LARGE-1.1` | 0.35B | Relative | CC BY-NC 4.0 |
| `DA3-BASE` | 0.12B | Relative | Apache 2.0 |
| `DA3-SMALL` | 0.08B | Relative | Apache 2.0 |

The **nested** model runs two networks: the any-view giant model predicts depth and poses, and a monocular metric-depth model provides a scale. The two are aligned with a least-squares fit, so the depth maps and camera translations come out in **meters**. The other any-view models return geometry up to an unknown scale factor, like a classic SfM reconstruction without ground control.

The `-1.1` checkpoints are retrained versions; the README recommends them over the originals. Note the licenses: the giant and large models are **non-commercial**. If you need a commercial-friendly model, use `DA3-BASE` or `DA3-SMALL` and fix the scale yourself (for example with the LiDAR alignment shown below).

## Installation

DA3 is installed from its GitHub repository. Its `pyproject.toml` declares `requires-python = ">=3.9, <=3.13"` (pip rejects 3.13.1 and later, so 3.9 to 3.12 is the safe range) and pins `numpy<2`, so create a fresh environment:

```bash
python3.12 -m venv .venv
source .venv/bin/activate

pip install "torch>=2" torchvision xformers
git clone https://github.com/ByteDance-Seed/Depth-Anything-3.git
cd Depth-Anything-3
pip install -e .
cd ..

# For reading LiDAR files later (lazrs adds LAZ support)
pip install "laspy[lazrs]"
```

The package already depends on `open3d`, `trimesh` and `huggingface_hub`, so those come along. You need a CUDA GPU: the model runs under `torch.autocast` with bfloat16 or float16, and the giant checkpoints are large. Model weights are downloaded from Hugging Face on first use.

## Running Depth Anything 3 on a Photo Set

Collect 10 to 50 overlapping photos of a scene, as you would for photogrammetry: walk around the object or along a facade and keep good overlap between consecutive shots. Put them in a folder and load the model:

```python
import glob
import os

import numpy as np
import torch
from depth_anything_3.api import DepthAnything3

PHOTO_DIR = "data/facade_photos"
image_paths = sorted(glob.glob(os.path.join(PHOTO_DIR, "*.jpg")))
print(f"Found {len(image_paths)} images")

device = torch.device("cuda")
model = DepthAnything3.from_pretrained("depth-anything/DA3NESTED-GIANT-LARGE-1.1")
model = model.to(device=device)

prediction = model.inference(
    image_paths,
    process_res=504,
    process_res_method="upper_bound_resize",
    use_ray_pose=True,
    ref_view_strategy="saddle_balanced",
)
```

A few parameters are worth understanding:

- `process_res=504` (the default): images are resized so their **longer** side is about 504 pixels, rounded to a multiple of 14 (the ViT patch size). Depth maps come out at this resolution, not at your camera's full resolution. Raising it gives denser clouds at the cost of GPU memory.
- `use_ray_pose=True`: derive the camera poses from the ray head instead of the camera decoder. The README describes this as slightly slower but more accurate; the default is `False`.
- `ref_view_strategy`: DA3 picks one view as the reference frame. `"saddle_balanced"` is the default; the docs suggest `"middle"` for video sequences.

`inference` also accepts PIL images or NumPy arrays instead of paths.

### Inspecting the Prediction

The call returns a `Prediction` dataclass with NumPy arrays:

```python
print("images:     ", prediction.processed_images.shape)  # (N, H, W, 3) uint8
print("depth:      ", prediction.depth.shape)             # (N, H, W) float32
print("confidence: ", prediction.conf.shape)              # (N, H, W)
print("extrinsics: ", prediction.extrinsics.shape)        # (N, 3, 4) world-to-camera
print("intrinsics: ", prediction.intrinsics.shape)        # (N, 3, 3)
print("metric:     ", bool(prediction.is_metric))
print("scale:      ", prediction.scale_factor)
```

Two details matter for the next step:

1. **Extrinsics are world-to-camera** (OpenCV/COLMAP convention) and are stored as 3×4 matrices. To move points from camera to world space you need the inverse.
2. **Intrinsics match the processed resolution**, so they line up with the depth maps pixel for pixel. Use `processed_images` for colors, not your original files.

`processed_images` is the resized input with ImageNet normalization undone, as `uint8` RGB.

## Fusing Depth Maps into a Point Cloud

Back-projection is the same math you would use for any depth camera. For a pixel `(u, v)` with depth `d`, the camera-space point is `d * K⁻¹ [u, v, 1]ᵀ`, and the world-space point is that point transformed by the camera-to-world matrix.

We also filter by confidence. DA3's depth head outputs confidence with an `exp(x) + 1` activation, so values are always above 1.0. In the nested model, sky pixels are set to a far depth with confidence exactly 1.0, the lowest possible value, so a strict `>` threshold also removes the sky.

```python
def to_homogeneous(ext):
    """Turn a (3, 4) world-to-camera matrix into a (4, 4) one."""
    if ext.shape == (4, 4):
        return ext.astype(np.float64)
    out = np.eye(4, dtype=np.float64)
    out[:3, :4] = ext
    return out


def fuse_depth_maps(prediction, conf_percentile=40.0, max_depth=None):
    """Back-project every view into one colored point cloud in world space."""
    depth = prediction.depth
    conf = prediction.conf
    images = prediction.processed_images
    n_views, height, width = depth.shape

    # One global threshold: drop the least confident pixels of the whole set
    conf_thr = np.percentile(conf, conf_percentile)

    us, vs = np.meshgrid(np.arange(width), np.arange(height))
    pixels = np.stack([us, vs, np.ones_like(us)], axis=-1).reshape(-1, 3).astype(np.float64)

    all_points, all_colors = [], []
    for i in range(n_views):
        d = depth[i].reshape(-1).astype(np.float64)
        valid = np.isfinite(d) & (d > 0) & (conf[i].reshape(-1) > conf_thr)
        if max_depth is not None:
            valid &= d < max_depth
        if not np.any(valid):
            continue

        k_inv = np.linalg.inv(prediction.intrinsics[i].astype(np.float64))
        rays = pixels[valid] @ k_inv.T          # (M, 3) rays with z = 1
        cam_points = rays * d[valid, None]       # (M, 3) camera space

        cam_to_world = np.linalg.inv(to_homogeneous(prediction.extrinsics[i]))
        world_points = cam_points @ cam_to_world[:3, :3].T + cam_to_world[:3, 3]

        all_points.append(world_points)
        all_colors.append(images[i].reshape(-1, 3)[valid])

    return np.concatenate(all_points), np.concatenate(all_colors)


points, colors = fuse_depth_maps(prediction, conf_percentile=40.0, max_depth=80.0)
print(f"Fused {len(points):,} points")
```

`conf_percentile=40.0` matches the default the DA3 GLB exporter uses (`conf_thresh_percentile`). `max_depth` is a safety net for the background: with the nested model it is in meters, so 80 m drops anything far behind a building. With a relative-scale model, leave it as `None` or pick a value after looking at `prediction.depth`.

None of the input arrays are modified: `reshape` returns views, and the boolean indexing creates copies, so you can call `fuse_depth_maps` again with different thresholds on the same `prediction`.

## Exporting to PLY with Open3D

Every view contributes points to the same surfaces, so the fused cloud is redundant and slightly noisy where views disagree. A voxel downsample and a statistical outlier filter clean it up before saving it as a [PLY file](/posts/ply-format/):

```python
import open3d as o3d

pcd = o3d.geometry.PointCloud()
pcd.points = o3d.utility.Vector3dVector(points)
pcd.colors = o3d.utility.Vector3dVector(colors.astype(np.float64) / 255.0)

pcd = pcd.voxel_down_sample(voxel_size=0.02)  # 2 cm, since the nested model is metric
pcd, kept_idx = pcd.remove_statistical_outlier(nb_neighbors=20, std_ratio=2.0)
print(f"After cleanup: {len(pcd.points):,} points")

o3d.io.write_point_cloud("da3_scene.ply", pcd)
```

`voxel_down_sample` averages points and colors inside each voxel, and `remove_statistical_outlier` drops points whose mean distance to their 20 nearest neighbors is more than two standard deviations above average. Open the PLY in CloudCompare, MeshLab or `o3d.visualization.draw_geometries([pcd])`.

The world frame is defined by the model (anchored to its reference view), not a geographic coordinate system. Y points down and Z points forward, as in OpenCV, so the scene may look upside down in viewers that assume Y-up.

### The CLI Shortcut

If you only need a quick look, the `da3` command does inference and export in one step. `auto` detects that the input is a folder of images:

```bash
da3 auto data/facade_photos \
    --model-dir depth-anything/DA3NESTED-GIANT-LARGE-1.1 \
    --export-format mini_npz-glb \
    --export-dir workspace/facade \
    --use-ray-pose \
    --auto-cleanup
```

This writes `scene.glb` (a colored point cloud with camera wireframes, rotated to glTF's Y-up convention and centered on the scene) and `exports/mini_npz/results.npz` with the `depth`, `conf`, `extrinsics` and `intrinsics` arrays. Use the Python API when you want control over filtering, as above.

### When You Already Have Camera Poses

If you have poses from COLMAP, an RTK drone or a mobile mapping system, DA3 can use them as input (pose-conditioned depth), which the authors say improves depth consistency. `inference` accepts `extrinsics` (N×4×4, world-to-camera) and `intrinsics` (N×3×3, for the original image size; DA3 rescales them with the images). With the default `align_to_input_ext_scale=True`, the output depth is rescaled to the units of your poses. For a COLMAP project with `images/` and `sparse/` folders, the CLI handles it directly:

```bash
da3 auto data/colmap_project \
    --model-dir depth-anything/DA3-LARGE-1.1 \
    --sparse-subdir 0 \
    --export-dir workspace/colmap_project \
    --auto-cleanup
```

This is a useful hybrid: let a classic pipeline (or GNSS) provide the poses and their georeferencing, and let DA3 provide dense depth, including on the textureless surfaces where MVS leaves holes.

## Comparing with LiDAR

A point cloud that looks good is not necessarily accurate. If you have a LiDAR scan of the same scene (from a terrestrial scanner, a handheld SLAM device or an airborne survey), you can measure the error. Crop the LiDAR to the photographed area first, for example with [PDAL](/posts/pdal-point-clouds/), then load it with laspy:

```python
import laspy

LIDAR_PATH = "data/facade_lidar.laz"

las = laspy.read(LIDAR_PATH)
lidar_xyz = las.xyz  # (M, 3) float64, scaled real-world coordinates

# Projected coordinates are large numbers; subtract an offset to keep precision
offset = lidar_xyz.mean(axis=0)
lidar = o3d.geometry.PointCloud()
lidar.points = o3d.utility.Vector3dVector(lidar_xyz - offset)
lidar = lidar.voxel_down_sample(voxel_size=0.02)
print(f"LiDAR: {len(lidar.points):,} points")
```

The [.LAS and .LAZ post](/posts/las-laz-format/) explains the format and the scale/offset fields that `las.xyz` applies for you.

### Aligning the Two Clouds

The DA3 cloud lives in the model's own frame, so we need a rigid transform to bring it onto the LiDAR. We use the global-then-local approach from the [registration guide](/posts/point-cloud-registration-open3d/): FPFH features with RANSAC for a coarse alignment, then ICP to refine it.

The twist is the final ICP: we let it estimate a **scale** as well (`with_scaling=True`). The scale it finds tells you how far off DA3's metric scale is. A value of 1.03 means DA3 made the scene 3% too small.

```python
reg = o3d.pipelines.registration
VOXEL = 0.10  # coarse voxel for feature matching, in meters


def preprocess_for_features(cloud, voxel):
    down = cloud.voxel_down_sample(voxel)
    down.estimate_normals(o3d.geometry.KDTreeSearchParamHybrid(radius=voxel * 2, max_nn=30))
    fpfh = reg.compute_fpfh_feature(
        down, o3d.geometry.KDTreeSearchParamHybrid(radius=voxel * 5, max_nn=100)
    )
    return down, fpfh


src_down, src_fpfh = preprocess_for_features(pcd, VOXEL)
tgt_down, tgt_fpfh = preprocess_for_features(lidar, VOXEL)

coarse = reg.registration_ransac_based_on_feature_matching(
    src_down,
    tgt_down,
    src_fpfh,
    tgt_fpfh,
    True,  # mutual_filter
    VOXEL * 1.5,
    reg.TransformationEstimationPointToPoint(False),
    3,
    [
        reg.CorrespondenceCheckerBasedOnEdgeLength(0.9),
        reg.CorrespondenceCheckerBasedOnDistance(VOXEL * 1.5),
    ],
    reg.RANSACConvergenceCriteria(100000, 0.999),
)
print(f"RANSAC fitness: {coarse.fitness:.3f}")

fine = reg.registration_icp(
    pcd,
    lidar,
    VOXEL * 0.5,
    coarse.transformation,
    reg.TransformationEstimationPointToPoint(with_scaling=True),
    reg.ICPConvergenceCriteria(max_iteration=100),
)

transform = fine.transformation
residual_scale = np.cbrt(np.linalg.det(transform[:3, :3]))
print(f"ICP fitness: {fine.fitness:.3f}, inlier RMSE: {fine.inlier_rmse:.3f} m")
print(f"Scale correction applied by ICP: {residual_scale:.4f}")
```

The RANSAC step assumes both clouds share roughly the same scale, which is why the metric nested model matters here. With a relative-scale model, RANSAC on FPFH features will usually fail. In that case, pick three or more matching points by hand (building corners work well) to get the initial transform, then run the same ICP with scaling.

Global registration across sensors is also harder than between two LiDAR scans: densities differ and photos only see the surfaces the camera saw. If the RANSAC fitness is low, try a larger `VOXEL` or crop both clouds more tightly.

### Measuring Cloud-to-Cloud Distance

With the clouds aligned, compute the distance from every DA3 point to its nearest LiDAR point and color the cloud by error:

```python
pcd.transform(transform)

dist = np.asarray(pcd.compute_point_cloud_distance(lidar))
print(f"Median distance: {np.median(dist):.3f} m")
print(f"90th percentile: {np.percentile(dist, 90):.3f} m")
print(f"Within 5 cm:     {(dist < 0.05).mean():.1%}")

# Blue = close to LiDAR, red = 20 cm or more away
t = np.clip(dist / 0.20, 0.0, 1.0)[:, None]
error_colors = (1.0 - t) * np.array([0.0, 0.3, 1.0]) + t * np.array([1.0, 0.1, 0.0])
error_cloud = o3d.geometry.PointCloud(pcd)
error_cloud.colors = o3d.utility.Vector3dVector(error_colors)

# Put both clouds back into the LiDAR's original coordinate system
error_cloud.translate(offset)
pcd.translate(offset)
o3d.io.write_point_cloud("da3_error_vs_lidar.ply", error_cloud)
o3d.io.write_point_cloud("da3_georeferenced.ply", pcd)
```

`compute_point_cloud_distance` is one-sided: it measures how far DA3 points are from the LiDAR, not how much of the LiDAR the photos covered. Gaps in photo coverage will not show up as error, so also look at the clouds side by side.

What you can expect depends heavily on the scene. In general, look for:

- **Scale drift:** the ICP scale factor is a direct measure of how well the metric head guessed the scene size.
- **Bent planes:** long facades or floors that curve slightly are a typical failure of learned depth; they show up as a color gradient in the error cloud.
- **Thin structures and edges:** depth maps are smooth at object boundaries, which creates "flying pixels" between foreground and background. The confidence filter removes most, but not all, of them.

## DA3 vs. Photogrammetry vs. LiDAR

This is not a replacement story. Each source has a clear place:

| Criterion | Depth Anything 3 | SfM + MVS photogrammetry | LiDAR |
| --- | --- | --- | --- |
| Processing time | Seconds on a GPU | Minutes to hours | Fast (sensor-side) |
| Input | Any overlapping photos, even few views | Many photos with strong overlap | Dedicated scanner |
| Textureless surfaces | Fills them in (learned prior) | Holes or noise | Measured directly |
| Absolute scale | Estimated (nested model) or none | Needs GCPs, GNSS or a scale bar | Native |
| Geometric guarantees | None; it is a prediction | Triangulation with known uncertainty | Direct range measurement |
| Output resolution | Limited by `process_res` | Full image resolution | Sensor point spacing |
| Georeferencing | None unless you provide poses | With GCPs or GNSS | With GNSS/INS |

Use DA3 when you need a fast, complete-looking reconstruction: previews in the field, robotics, initialization for [Gaussian Splatting](/posts/gsplat-lidar-gaussian-splats/), or filling holes in an MVS result. Use photogrammetry or LiDAR when the numbers will be used for engineering, surveying or legal measurements. The most interesting setup is a combination: LiDAR or GNSS provides scale and georeferencing, and DA3 adds dense geometry and color from cheap photos.

## Practical Tips

- **GPU memory grows with the number of views.** All views attend to each other, so memory and time grow quickly with N. For long videos, the repository includes **DA3-Streaming**, which runs inference in sliding windows.
- **Resolution is a dial, not a fixed limit.** Try `process_res=756` or higher when you have the memory; depth detail improves, and the cloud gets denser.
- **Order matters for video.** For sequential frames, `ref_view_strategy="middle"` is what the docs recommend.
- **Check the licenses** before using the giant or large checkpoints in a commercial product.
- **Keep the confidence filter.** Without it, the fused cloud fills up with low-confidence points at depth discontinuities.

## Conclusion

Depth Anything 3 turns a folder of photos into depth maps, camera poses and a metric point cloud in a single forward pass, with no feature matching or bundle adjustment. In this tutorial we ran the nested model through the Python API, back-projected its depth maps with confidence filtering, cleaned and exported the result to PLY with Open3D, and aligned it to a LiDAR scan to measure both its scale error and its point-wise distance. The pattern is general: treat feed-forward reconstruction as a fast, dense, but unverified estimate, and use LiDAR, ground control or known poses wherever accuracy matters.

## References

- [Depth Anything 3: Recovering the Visual Space from Any Views (arXiv 2511.10647)](https://arxiv.org/abs/2511.10647)
- [Depth Anything 3 GitHub repository](https://github.com/ByteDance-Seed/Depth-Anything-3)
- [Depth Anything 3 Python API documentation](https://github.com/ByteDance-Seed/Depth-Anything-3/blob/main/docs/API.md)
- [Depth Anything 3 CLI documentation](https://github.com/ByteDance-Seed/Depth-Anything-3/blob/main/docs/CLI.md)
- [Depth Anything 3 project page](https://depth-anything-3.github.io)
- [LiDAR-VGGT: Cross-Modal Coarse-to-Fine Fusion for Globally Consistent and Metric-Scale Dense Mapping (arXiv 2511.01186)](https://arxiv.org/abs/2511.01186)
- [Open3D documentation](https://www.open3d.org/docs/release/)
- [laspy documentation](https://laspy.readthedocs.io/)
