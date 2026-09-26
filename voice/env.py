"""Process-level fixes that must run before torch / faiss are imported (spec §6)."""
import os


def apply_env_fixes() -> None:
    # faiss and torch each ship an OpenMP runtime; loading both segfaults (exit 139) on macOS.
    os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
    os.environ.setdefault("OMP_NUM_THREADS", "1")


def allow_hubert_checkpoint() -> None:
    # torch >= 2.6 loads with weights_only=True; hubert_base.pt pickles a fairseq Dictionary.
    import torch
    from fairseq.data.dictionary import Dictionary

    torch.serialization.add_safe_globals([Dictionary])
