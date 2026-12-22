---
author: Obed Macallums
pubDatetime: 2026-12-22T13:24:58Z
title: "Upgrading PDAL Pipelines to 2.10: What Changed for Python Workflows"
slug: pdal-2-10-upgrade
featured: false
draft: false
tags:
  - pdal
  - point-cloud
  - lidar
  - python
  - gis
description:
    A practical guide to moving PDAL pipelines and the Python bindings to PDAL 2.10. Learn which changes can alter your outputs (empty views, height-above-ground clamping, expression parsing, normals), which new stages are worth adopting, and how to build a regression test that compares results before and after the upgrade.
---

PDAL 2.10.0 came out in early 2026. Most of it is additions: new filters, new options and many bug fixes. But a few changes affect behavior that existing pipelines rely on, such as how empty point views move through a pipeline and how height above ground is clamped. If you run PDAL from Python, these show up as a different `pipeline.arrays` result or slightly different numbers in your outputs, not as an error. This guide goes through the changes that matter for Python workflows, shows how to adjust your pipelines, and builds a small regression test so the upgrade is something you can measure instead of something you hope works.

This post assumes you know the basics of PDAL pipelines from [Processing Point Clouds with PDAL](/posts/pdal-point-clouds/). Everything here was checked against the PDAL source code at the `2.9.0`, `2.9.3` and `2.10.0` tags. That distinction matters because several features listed in the 2.10 notes were already backported to the 2.9.x patch releases.

## Table of Contents

## What Is in PDAL 2.10

The 2.10.0 release notes group dozens of pull requests. For a Python pipeline user, the changes fall into three groups:

| Change | Where it first appears | Effect on existing pipelines |
| --- | --- | --- |
| Filters skip empty views | 2.9.x patch releases, refined in 2.10 | `pipeline.arrays` can be an empty list |
| `filters.hag_dem` `min_clamp` / `max_clamp` / `class` | 2.9.x patch releases | Negative HAG values are clamped to about zero |
| `filters.smrf` `ground_class` / `other_class`, `class` on `hag_nn` and `hag_delaunay` | 2.9.x patch releases | None unless you use them |
| `filters.radiusassign` | 2.9.x patch releases | New stage |
| Expression parser fixes (parentheses, trailing text) | 2.10 | Some expressions parse differently or now raise an error |
| `filters.normal` `radius` option | 2.10 | `knn` and `radius` cannot be combined |
| `filters.georeference` output tagged as `EPSG:4978` | 2.10 | Output now carries a spatial reference |
| `writers.gdal` percentile bands (`p<N>`) | 2.10 | New output types in `binmode` |
| `filters.m3c2` change detection | 2.10 | New stage |
| Minimum GDAL version is 3.8 | 2.9.x patch releases | Only affects source builds |

If you are upgrading from 2.9.3, the first group is already in your installation. If you are upgrading from 2.8 or 2.9.0, everything in the table is new to you.

## Installing 2.10 Alongside Your Current Version

Don't upgrade in place. Create a separate environment so you can run the same pipelines with the old and new versions side by side:

```bash
# Keep your current environment (e.g. "pdal29") untouched
conda create -n pdal210 -c conda-forge "pdal>=2.10" python-pdal pytest
conda activate pdal210

pdal --version
```

The Python bindings are versioned separately from the C++ library: `pdal` on PyPI is at 3.5.x and works with any PDAL library from 2.7 on. Check both from Python:

```python
import json
import pathlib

import numpy as np
import pdal

print("python-pdal:", pdal.__version__)
print("PDAL library:", pdal.info.version)

# pdal.info is a SimpleNamespace, not a dict
PDAL_VERSION = (pdal.info.major, pdal.info.minor)
print("Running on PDAL 2.10 or newer:", PDAL_VERSION >= (2, 10))
```

Note that `pdal.info` is a `types.SimpleNamespace` with `version`, `major`, `minor` and `patch` attributes, so `pdal.info["version"]` raises a `TypeError`.

## Step 1: Capture a Baseline Before Upgrading

You need a record of what your pipelines produce today before you change anything. Instead of storing full output files, store a **fingerprint** of each result: point count, per-dimension statistics and the classification histogram. That is small enough to commit next to your pipelines and detailed enough to catch the changes described below.

Start with a helper that runs a pipeline and always returns a single structured array, even when PDAL returns several views or none at all:

```python
def run_pipeline(spec):
    """Execute a PDAL pipeline (JSON string) and return one structured array."""
    pipeline = pdal.Pipeline(spec)
    pipeline.execute()

    # A pipeline can return several views (e.g. after filters.splitter),
    # one empty view, or, since the empty-view changes, no view at all.
    arrays = [arr for arr in pipeline.arrays if len(arr) > 0]
    if not arrays:
        return np.zeros(0, dtype=[("X", "f8"), ("Y", "f8"), ("Z", "f8")])
    return np.concatenate(arrays)
```

`pipeline.arrays` is built from the views the last stage returns: one NumPy structured array per view. Views from the same pipeline share one point layout, so `np.concatenate` works on them.

Now the fingerprint:

```python
FINGERPRINT_DIMS = ("X", "Y", "Z", "Intensity", "HeightAboveGround")


def fingerprint(points):
    """Summarize a structured array so two runs can be compared."""
    summary = {"count": int(len(points)), "dims": {}, "classes": {}}
    if len(points) == 0:
        return summary

    for name in FINGERPRINT_DIMS:
        if name not in points.dtype.names:
            continue
        values = points[name].astype(np.float64)
        summary["dims"][name] = {
            "min": float(values.min()),
            "max": float(values.max()),
            "mean": float(values.mean()),
            "std": float(values.std()),
            "negative": int((values < 0).sum()),
        }

    if "Classification" in points.dtype.names:
        classes, counts = np.unique(points["Classification"], return_counts=True)
        summary["classes"] = {str(int(c)): int(n) for c, n in zip(classes, counts)}

    return summary
```

The `negative` counter is there on purpose: it is how you will catch the height-above-ground change.

Finally, a script that runs every pipeline in a directory and writes the fingerprints to a JSON file named after the PDAL version:

```python
PIPELINE_DIR = pathlib.Path("pipelines")


def capture(pipeline_dir, out_dir=pathlib.Path("baselines")):
    out_dir.mkdir(exist_ok=True)
    results = {}
    for path in sorted(pipeline_dir.glob("*.json")):
        points = run_pipeline(path.read_text())
        results[path.name] = fingerprint(points)
        print(f"{path.name}: {results[path.name]['count']} points")

    out_file = out_dir / f"pdal-{pdal.info.version}.json"
    out_file.write_text(json.dumps(results, indent=2, sort_keys=True))
    return out_file
```

Pipelines that end in a writer still return their views to Python, so you don't need to strip the writers out. Run `capture(PIPELINE_DIR)` once in the old environment and once in the new one, and you have two files to compare.

## Step 2: Behavior Changes That Can Alter Your Outputs

### Empty Views No Longer Reach Filters

This is the change most likely to break Python code. In PDAL 2.9.0, `Filter::run` returned the view it received even when it was empty, and some filters crashed on empty input (issue #4769 reported a segfault downstream of a reader that returned no points). Starting with the 2.9.x patch releases, and refined in 2.10, `StageRunner::run` **does not run a filter at all** when its input has zero points. The skipped filter returns no views, and debug logging records that the filter was not applied.

You can see the effect with a range filter that removes everything, followed by another filter:

```python
INPUT_LAZ = "input.laz"

empty_spec = json.dumps({
    "pipeline": [
        {"type": "readers.las", "filename": INPUT_LAZ},
        {"type": "filters.range", "limits": "Classification[99:99]"},
        {"type": "filters.outlier", "method": "statistical", "mean_k": 8, "multiplier": 2.0},
    ]
})

empty_pipeline = pdal.Pipeline(empty_spec)
empty_count = empty_pipeline.execute()
print("points:", empty_count, "views:", len(empty_pipeline.arrays))
```

`filters.range` still produces an empty view, but `filters.outlier` receives it, is skipped and returns nothing. Because `filters.outlier` is the last stage, `pipeline.arrays` is an empty list. Code that reads `empty_pipeline.arrays[0]` directly, which worked before, now raises an `IndexError`. Check the list first:

```python
points = empty_pipeline.arrays[0] if empty_pipeline.arrays else None
print("first view:", None if points is None else len(points))
```

Always guard `arrays[0]`, or use a helper like `run_pipeline` above that normalizes the result. Two related details:

- If a filter's `where` option matches no points but the view itself is not empty, the filter is skipped and the unmatched points pass through unchanged. That case is safe.
- A pipeline whose last stage is a **writer** still gets an (empty) view, because writers are not filters. `writers.gdal` will throw `Unable to write GDAL data with no points for output.` unless you set `"allow_empty": true`.

If you batch-process tiles, it is worth adding `"allow_empty": true` to raster writers for tiles that a crop or range filter may empty out.

### Height Above Ground Is Clamped by Default

`filters.hag_dem` gained `min_clamp`, `max_clamp`, `nodata_hag` and `class` options during the 2.9.x series. They are listed in the 2.10 notes, and this is where people upgrading from 2.8 or 2.9.0 will notice them. The default for `min_clamp` is `std::numeric_limits<double>::min()`, and in C++ that is the **smallest positive double** (about `2.2e-308`), not the most negative one. The clamping code is:

```cpp
hag = z - val;
if (val == m_bandNoData)
    hag = m_noDataHeight;
else if (hag < m_minClamp)
    hag = m_minClamp;
else if (hag > m_maxClamp)
    hag = m_maxClamp;
```

So with default options, every point below the DEM surface gets a HAG of about zero instead of a negative value. If your downstream logic uses negative HAG values, for example to flag low noise or to evaluate DTM quality, set `min_clamp` explicitly:

```json
{
  "type": "filters.hag_dem",
  "raster": "dtm.tif",
  "min_clamp": -1000.0,
  "nodata_hag": 0.0
}
```

The fingerprint's `negative` counter for `HeightAboveGround` shows this immediately: the baseline from 2.9.0 has a non-zero count, and the 2.10 run without `min_clamp` has zero.

The new `class` option (default `2`) also lets `hag_dem`, `hag_nn` and `hag_delaunay` use a ground class other than ASPRS 2. Similarly, `filters.smrf` now accepts `ground_class` (default `2`), `other_class` (default `1`) and `only_ground` (default `false`). The defaults reproduce the old behavior, so you only need these if your project uses a custom class scheme:

```json
[
  {
    "type": "filters.smrf",
    "ground_class": 2,
    "other_class": 1,
    "only_ground": true
  },
  {
    "type": "filters.hag_nn",
    "class": 2
  }
]
```

With `only_ground: true`, SMRF only writes the classification of points it detects as ground and leaves the classes of the other points alone. That is useful when you run SMRF on data that already contains building or vegetation classes.

### Expression Parsing Is Stricter and Fixed

PDAL 2.10 fixes a parser regression with parentheses in expressions (#4921). The new unit test checks that these three expressions select 4, 4 and 5 points of a ramp:

```text
(Y - 25) / 4 < 20
((Y - 25) / 4) < 20
((Y - 25) / 4) <= 20
```

If you worked around the bug by rewriting expressions, you can go back to the natural form. The same change also adds an end-of-input check: if text remains after a valid expression, `filters.expression` (and every stage that uses `where`) now fails with an error like `Found 'andsomeextra' following valid expression.` Typos that 2.9 silently ignored, such as a stray `)` or a misspelled `&&`, now stop the pipeline. To find them without processing any data, validate every pipeline. `pdal pipeline --validate` exits with status 0 even when the pipeline is invalid and reports the result as JSON (`"valid": true` or `"valid": false` plus an `error_detail`), so check its output instead of the exit code:

```bash
for f in pipelines/*.json; do
  result=$(pdal pipeline --validate "$f" 2>&1)
  echo "$result" | grep -q '"valid": true' || echo "INVALID: $f: $result"
done
```

### Normals by Radius

`filters.normal` can now find neighbors within a fixed radius instead of the k nearest. In the 2.10 source, setting both options is an error:

```json
{
  "type": "filters.normal",
  "radius": 0.5,
  "always_up": true
}
```

If you set `knn` explicitly and add `radius`, the stage throws `Cannot set both knn and radius.` The default `knn` of 8 doesn't count as "set", so you only need to remove `knn` if it appears in your JSON. When you use `knn`, the computation is the same as before: the filter still requests `knn + 1` neighbors, because the query point is returned as its own neighbor.

### Georeferenced Output Now Has an SRS

`filters.georeference` turns scanner-frame points into ECEF coordinates. In 2.10 it also sets the output spatial reference to `EPSG:4978`, so writers and later stages know what the coordinates are. The official example still passes `in_srs` explicitly to the reprojection that follows, and keeping it there is harmless:

```json
[
  {
    "type": "filters.reprojection",
    "in_srs": "EPSG:4978",
    "out_srs": "EPSG:2154+5720"
  }
]
```

## Step 3: New Stages Worth Adopting

### Percentile Rasters with writers.gdal

In 2.10, `writers.gdal` can write percentile bands. They only work in `binmode` (statistics from the points inside each cell), so the writer throws `Can't output percentiles without 'binmode=true'.` if you forget it. A canopy height model built from the 95th percentile is much less sensitive to isolated high returns than one built from `max`:

```json
{
  "pipeline": [
    {"type": "readers.las", "filename": "normalized.laz"},
    {
      "type": "writers.gdal",
      "filename": "chm.tif",
      "dimension": "HeightAboveGround",
      "resolution": 1.0,
      "binmode": true,
      "output_type": "max,p50,p95",
      "allow_empty": true
    }
  ]
}
```

Percentiles are written after the standard statistics and named `p50`, `p95`, and so on. They are not included in `"all"`, must be integers from 0 to 100, and are not supported in streaming mode.

### Neighbor-Based Updates with filters.radiusassign

`filters.radiusassign` updates points of one domain that have at least one neighbor of another domain within a radius. By default the search is in 2D, and you can limit the vertical window with `max2d_above` / `max2d_below`, or switch to 3D with `is3d`. For example, to flag ground points within one meter of a building:

```json
{
  "type": "filters.radiusassign",
  "src_domain": "Classification[2:2]",
  "reference_domain": "Classification[6:6]",
  "radius": 1.0,
  "max2d_above": 5.0,
  "update_expression": "UserData = 1"
}
```

`radius` must be greater than zero and `update_expression` cannot be empty, otherwise the stage fails during initialization. Note that the example in the official stage docs is missing commas; the JSON above is valid.

### Change Detection with filters.m3c2

`filters.m3c2` is new in 2.10. It implements the M3C2 algorithm (Lague et al., 2013) for measuring 3D distances between two epochs of the same scene. It needs three inputs, in this order: the reference cloud, the compared cloud and a set of core points. It returns only the core points, with seven new dimensions (`m3c2_distance`, `m3c2_uncertainty`, `m3c2_significant`, `m3c2_std_dev1`, `m3c2_std_dev2`, `m3c2_count1`, `m3c2_count2`).

Thin the reference survey into core points first:

```json
{
  "pipeline": [
    "survey_2024.laz",
    {"type": "filters.voxelcenternearestneighbor", "cell": 2.0},
    "cores.laz"
  ]
}
```

Then run M3C2 from Python with explicit tags, so the input order is unambiguous:

```python
m3c2_spec = json.dumps({
    "pipeline": [
        {"type": "readers.las", "filename": "survey_2024.laz", "tag": "before"},
        {"type": "readers.las", "filename": "survey_2025.laz", "tag": "after"},
        {"type": "readers.las", "filename": "cores.laz", "tag": "cores"},
        {
            "type": "filters.m3c2",
            "inputs": ["before", "after", "cores"],
            "normal_radius": 5.0,
            "cyl_radius": 2.0,
            "cyl_halflen": 5.0,
            "reg_error": 0.05,
        },
    ]
})

cores = run_pipeline(m3c2_spec)
if len(cores) > 0:
    significant = cores[cores["m3c2_significant"] == 1]
    distances = significant["m3c2_distance"]
    print(f"{len(significant)} of {len(cores)} core points changed significantly")
    if len(distances) > 0:
        print(f"Median significant change: {np.nanmedian(distances):.3f} m")
```

`reg_error` is your co-registration error. It feeds the confidence interval in `m3c2_uncertainty`, so set it to the residual of your alignment step (for example, from `filters.icp`) instead of leaving it at `0`. If you write the result to LAS, add `"extra_dims": "all"` to `writers.las` so the seven new dimensions are kept.

## Step 4: A Regression Test for the Upgrade

With baselines from both versions, write a pytest test that compares fingerprints with a tolerance and reports exactly what changed. Small floating-point differences are expected after any library upgrade. What you want to catch is a different point count, a class histogram that moved, or a statistic that shifted by more than noise.

```python
BASELINE_FILE = pathlib.Path("baselines/pdal-2.9.0.json")
REL_TOL = 1e-6


def compare_fingerprints(old, new, rel_tol=REL_TOL):
    """Return a list of human-readable differences between two fingerprints."""
    problems = []
    if old["count"] != new["count"]:
        problems.append(f"count {old['count']} -> {new['count']}")
    if old["classes"] != new["classes"]:
        problems.append(f"classes {old['classes']} -> {new['classes']}")

    for dim, old_stats in old["dims"].items():
        new_stats = new["dims"].get(dim)
        if new_stats is None:
            problems.append(f"{dim} missing in new output")
            continue
        for key, old_value in old_stats.items():
            new_value = new_stats[key]
            scale = max(abs(old_value), 1.0)
            if abs(new_value - old_value) > rel_tol * scale:
                problems.append(f"{dim}.{key} {old_value} -> {new_value}")
    return problems


def test_pipelines_match_baseline():
    baseline = json.loads(BASELINE_FILE.read_text())
    failures = {}
    for name, old in baseline.items():
        spec = (PIPELINE_DIR / name).read_text()
        new = fingerprint(run_pipeline(spec))
        problems = compare_fingerprints(old, new)
        if problems:
            failures[name] = problems
    assert not failures, json.dumps(failures, indent=2)
```

To use it, put the helpers from this post and the test into `test_pdal_upgrade.py` next to your `pipelines/` folder, then run:

```bash
conda activate pdal210
pytest -q test_pdal_upgrade.py
```

The first run will probably fail, and that is the point. Each failure names a pipeline and a metric. A `HeightAboveGround.negative` count that dropped to zero means you need `min_clamp`; a count change in a pipeline that ends with a filter may point to the empty-view behavior; and a pipeline that fails during execution is often a stricter expression. Fix the pipeline, or, if the new result is correct, capture a new baseline with `capture(PIPELINE_DIR)` and commit it with a note that explains why the numbers changed.

Running this test in CI on every dependency bump (for example, in a GitHub Actions job using a small sample tile) turns future upgrades, such as the 2.10.x patch releases, into a routine check.

## Conclusion

PDAL 2.10 is a solid release, and most pipelines run unchanged. The changes that need attention are easy to miss because they don't raise errors: filters are skipped on empty views, so Python code can get an empty `arrays` list; `filters.hag_dem` clamps negative heights to about zero unless you set `min_clamp`; and the expression parser now rejects trailing text that older versions ignored. Several of these arrived in 2.9.x patch releases, so even a minor update can change your results.

The safest way to upgrade is to treat it as an experiment: install 2.10 in a separate environment, fingerprint the output of every pipeline before and after, and let a regression test tell you what changed. Once your pipelines pass, the new stages are worth a look: percentile rasters in `writers.gdal`, neighbor-based updates with `filters.radiusassign`, and M3C2 change detection for multi-epoch LiDAR surveys.

## References

- [PDAL 2.10.0 release notes (GitHub)](https://github.com/PDAL/PDAL/releases/tag/2.10.0)
- [PDAL 2.10.0 on NewReleases](https://newreleases.io/project/github/PDAL/PDAL/release/2.10.0)
- [PDAL source code (GitHub)](https://github.com/PDAL/PDAL)
- [PDAL Python bindings (GitHub)](https://github.com/PDAL/python)
- [pdal on PyPI](https://pypi.org/project/pdal/)
- [PDAL documentation: stages reference](https://pdal.io/en/latest/stages/index.html)
- [Issue #4769: segfault in subsequent stages when the reader returns no points](https://github.com/PDAL/PDAL/issues/4769)
- [Pull request #4774: protect filters against empty views](https://github.com/PDAL/PDAL/pull/4774)
