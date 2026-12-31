"""Local speech models, worker resource budgets and decoding policy."""
import torch


def load_voices(ru_path, en_path, threads):
    """Load the configured local Silero voices before initializing Whisper."""
    def read(path):
        voice = torch.package.PackageImporter(path).load_pickle('tts_models', 'model')
        voice.to(torch.device('cpu'))
        return voice

    torch.set_num_threads(threads)
    try:
        return read(ru_path), read(en_path) if en_path else None
    finally:
        # Some Silero packages force one process-wide thread during import.
        # Restore the operator's budget before Whisper loads or serves any request.
        torch.set_num_threads(threads)


class StreamedBlock(torch.nn.Module):
    """Retain master weights on the host. Borrow GPU storage for one forward pass."""

    def __init__(self, block):
        super().__init__()
        self.block = block

    def forward(self, x):
        weights = {key: tensor.to(x.device) for key, tensor in self.block.state_dict().items()}
        return torch.func.functional_call(self.block, weights, (x,), strict=True)


def decode_options_for(profile, device, limit_mib):
    """Validate the decoding mode before loading weights or allocating GPU memory."""
    if profile == 'standard':
        return {}
    if profile == 'turbo-stream':
        require_streaming_profile(device, limit_mib)
    elif profile == 'accurate-cpu':
        if device.type != 'cpu':
            raise ValueError('accurate-cpu requires a CPU device')
    else:
        raise ValueError('Unknown speech profile')
    return {'beam_size': 3}


def require_streaming_profile(device, limit_mib):
    if device.type != 'cuda' or not 1400 <= limit_mib <= 1536:
        raise ValueError('turbo-stream requires CUDA with an allocator limit of 1400 to 1536 MiB')


def stage_encoder(model, device):
    """Keep the complete decoder and 18 audio blocks resident. Never move all weights at once."""
    dims = model.dims
    if (dims.n_audio_layer, dims.n_audio_state, dims.n_text_layer, dims.n_mels) != (32, 1280, 4, 128):
        raise ValueError('turbo-stream requires Whisper large-v3-turbo')
    blocks = model.encoder.blocks
    if len(blocks) != dims.n_audio_layer:
        raise ValueError('Unexpected Whisper encoder block count')
    model.encoder.blocks = blocks[:18]
    model.to(device)
    model.encoder.blocks.extend(StreamedBlock(block) for block in blocks[18:])
