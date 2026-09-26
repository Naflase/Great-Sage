import glob, sys, torch
from fairseq.data.dictionary import Dictionary
torch.serialization.add_safe_globals([Dictionary])
from rvc_python.infer import RVCInference
dev = sys.argv[1] if len(sys.argv) > 1 else "mps:0"
pth = glob.glob("voices/rvc/*.pth")[0]; idx = glob.glob("voices/rvc/*.index")[0]
r = RVCInference(device=dev)
r.load_model(pth, version="v2", index_path=idx)
out = r.vc.vc_single(sid=0, input_audio_path="voices/test-rvc/1_base_voicevox.wav", f0_up_key=0, f0_method="rmvpe",
    file_index=idx, index_rate=0.6, filter_radius=3, resample_sr=0, rms_mix_rate=0.25, protect=0.33, f0_file="", file_index2="")
print("TYPE", type(out), flush=True)
if isinstance(out, tuple): print(out[0][-2500:])
else:
    from scipy.io import wavfile
    wavfile.write("voices/test-rvc/2_rvc.wav", r.vc.tgt_sr, out); print("WROTE", r.vc.tgt_sr)
