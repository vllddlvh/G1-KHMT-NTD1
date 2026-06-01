# ChemisARtry - Education - UETLab

[![Docs](https://img.shields.io/readthedocs/avocado-classifier?label=docs)](https://drive.google.com/drive/u/0/folders/1yq39ayVz47d7rvcrqUhlfh-7UJNwe2eb)

## About
**ChemisARtry** is an EdTech platform designed to visualize chemistry concepts through 3D graphics and Augmented Reality (AR). The project aims to transform abstract theories—such as spatial structures, atomic bonds, and reaction mechanisms—into interactive and highly engaging learning experiences, empowering high school students to proactively study and experiment.

The system is built on a modern Frontend architecture utilizing **React 19**, **Vite**, and **TanStack Router**, combined with the rendering power of **Three.js** for 3D molecular modeling. The interactive AR Lab mode is driven by **MediaPipe**'s hand-tracking algorithms, enabling natural gesture controls without external hardware. The backend leverages **Supabase** for user authentication and progress tracking, while integrating with the **PubChem API** in real-time to provide an infinitely scalable library of chemical compounds.

## Installation and Usage

### 1. System Requirements:
To ensure a smooth development environment, your system should meet the following requirements:
* **Node Environment:** Node.js v18.0+ is required. We highly recommend using **Bun** (v1.0+) as the default package manager (the project is pre-configured with `bunfig.toml` and `bun.lockb`).
* **OS & Hardware:** Cross-platform support. The Vite build process and Three.js 3D rendering are highly optimized and run smoothly on modern architectures, including Apple Silicon (M-series chips).
* **Web Browser:** A modern web browser with full support for WebGL (for 3D rendering) and WebRTC/Camera API (for Webcam access in AR mode).

### 2. Installation

**Step 1: Clone the repository**
```bash
git clone [https://github.com/uetlab/chemisartry-education-uetlab.git](https://github.com/uetlab/chemisartry-education-uetlab.git)
cd chemisartry-education-uetlab
```

**Step 2: Install Dependencies**
The project uses Bun as the primary package manager. Run the following command in the root directory:
```bash
bun install
```
*(Note: If you haven't installed Bun, you can still use `npm install` or `pnpm install`)*

**Step 3: Setup Supabase Database**
Create a `.env` file in the root directory and configure your Supabase connection variables:
```env
VITE_SUPABASE_URL=https://<your-project-id>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-key>
```
*(Note: The schema initialization and Row Level Security (RLS) setup scripts are available in the `supabase/full_setup.sql` file).*

### 3. Usage

**Start the Development Server:**
To run the application in your local environment, use:
```bash
bun run dev
```
Open your browser and navigate to `http://localhost:5173` (or the specific port provided by Vite).

**Core Modules Guide:**
* **Learning Roadmap:** Navigate to `/learn` to experience a structured 22-lesson pathway. Users can read theories, interact with 3D models, and complete quizzes to build their learning Streak.
* **Compound Explorer & Periodic Table:** Access the tools module (`/tools/explorer` or `/tools/periodic-table`) to freely search and render 3D spatial structures of millions of molecules fetched in real-time from PubChem.
* **AR & Simulation Lab (Virtual Lab):**
    * **Sim Lab Mode:** Simulate chemical reactions in a static 3D space via drag-and-drop mechanics.
    * **AR Lab Mode:** Grant Webcam permissions to experience passthrough AR. Place your hands in front of the camera to let the system track your gestures, allowing you to manually rotate, scale, and interact with virtual molecules in real space without needing controllers.
