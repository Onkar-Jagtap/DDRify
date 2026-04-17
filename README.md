# DDRify Pro

**Designed as a generalizable AI workflow, not limited to sample reports.**

## What It Does
**DDRify Pro** is a heavy-duty, AI-powered diagnostic engine built for technical inspectors, engineers, and waterproofing professionals. Instead of spending hours cross-referencing field notes, thermal images, and site conditions, DDRify Pro automatically fuses everything into a single, polished **Detailed Diagnostic Report (DDR)**. 

It generates a beautifully structured, client-ready PDF that natively understands waterproofing and structural terminology.

## How It Works

1. **Dual-Input Data Ingestion:**
   Users upload raw field data across two primary dimensions:
   * **Visual Inspection Data:** General site observations, crack descriptions, moisture levels, plumbing notes, and client info.
   * **Thermal Analytics:** FLIR or thermal sensor data pinpointing temperature differentials, structural dampness patterns, and thermal anomalies.

2. **AI Inference & Diagnostics Parsing:**
   The core intelligence engine uses advanced LLMs to parse, clean, and combine the reports. It maps visual surface problems (Positive Side Inputs) directly to internal hidden thermal issues (Negative Side Inputs) for the exact same physical area. It actively detects and eliminates redundant points and drops unnecessary jargon.

3. **Smart Schema Population:**
   The data is cleanly mapped into a strict JSON schema representing industry-standard DDR layouts, organizing everything chronologically:
   * Introduction & Scope of Work
   * General Site & Client Information
   * Area-by-Area Observations
   * Summary Strategy & Suggested Therapies
   * Precautions & Limitations

4. **Dynamic Export Engine:**
   The parsed outputs are rendered into an interactive UI containing completeness scores and conflict checking. With one click, an advanced block-iterating PDF engine perfectly slices the document into A4 pages and downloads a flawless, professional Detailed Diagnostic Report PDF.
