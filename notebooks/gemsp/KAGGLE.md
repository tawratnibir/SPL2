# Run GemSP on a Kaggle GPU

The notebook automatically uses CUDA when Kaggle assigns a GPU. The default is
the quality-focused `Qwen/Qwen3-Embedding-4B` model at its full 2,560 dimensions.
It starts at batch size 8 and automatically halves the batch if CUDA runs out of
memory. This profile is intended for GPU execution.

## 1. Authenticate the Kaggle CLI locally

Install the current CLI in your local environment and use Kaggle's OAuth flow:

```bash
python -m pip install --upgrade kaggle
kaggle auth login
```

Do not put Kaggle credentials in this directory or in the notebook.

## 2. Configure the kernel owner

Open `kernel-metadata.json` and replace `YOUR_KAGGLE_USERNAME` with your Kaggle
username slug. Keep the notebook private unless you intentionally want to
publish it.

The metadata enables both a GPU and internet access. Internet access is needed
to download the GPT2SP CSV files and the public Qwen model during the first run.

## 3. Optional Hugging Face token

`Qwen/Qwen3-Embedding-4B` is public, so a Hugging Face token is not required.
If Hub rate limits cause trouble, create a read-only Hugging Face token. In the
Kaggle notebook editor, add it under **Add-ons → Secrets** with the label
`HF_TOKEN`. The notebook reads that secret automatically and never prints it.

Do not paste the token into the notebook, metadata, terminal command, or chat.

## 4. Upload and start the GPU run

Run this from the repository root:

```bash
kaggle kernels push -p notebooks/gemsp --accelerator NvidiaTeslaT4
```

Pushing creates a new private notebook version and starts it. Check progress:

```bash
kaggle kernels status YOUR_KAGGLE_USERNAME/gemsp-qwen-gpu
kaggle kernels logs YOUR_KAGGLE_USERNAME/gemsp-qwen-gpu
```

## 5. Download the trained bundle and reports

After the status is complete:

```bash
kaggle kernels output YOUR_KAGGLE_USERNAME/gemsp-qwen-gpu -p kaggle-output
```

The important outputs are:

- `models/gemsp/gemsp_bundle.joblib`
- `models/gemsp/metadata.json`
- `reports/gemsp/`
- `data/gemsp/embeddings/` (optional cache; much larger than the model bundle)

Copy the downloaded `models/gemsp/` artifacts into the same location in this
repository before using local prediction mode.
