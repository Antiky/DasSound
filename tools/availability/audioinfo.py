"""Codec and bitrate read from the first bytes of a captured stream or file.

Every function works on whatever prefix of the data is available, so live streams can be
measured from a few hundred kilobytes without waiting for the full programme.
"""

MPEG_BITRATES = {
    (3, 3): [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],   # MPEG-1 Layer III, kb/s
    (3, 2): [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],  # MPEG-1 Layer II
    (3, 1): [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],  # MPEG-1 Layer I
    (2, 3): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],      # MPEG-2 Layer III
    (0, 3): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],      # MPEG-2.5 Layer III
    (2, 2): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],      # MPEG-2/2.5 Layer II
    (0, 2): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    (2, 1): [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],  # MPEG-2/2.5 Layer I
    (0, 1): [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
}
MPEG_RATES = {3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000]}   # by version bits
AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]
FLAC_RATES = [0, 88200, 176400, 192000, 8000, 16000, 22050, 24000, 32000, 44100, 48000, 96000, 1, 2, 0, 0]

MAX_FRAMES = 8000


def mpeg_frame(data, pos):
    """Header of one MPEG audio frame as a dict, or None when the bytes are not a frame header."""
    if pos + 4 > len(data):
        return None
    first, second, third, fourth = data[pos:pos + 4]
    if first != 0xFF or second & 0xE0 != 0xE0:
        return None
    version = (second >> 3) & 3
    layer = 4 - ((second >> 1) & 3)        # wire bits 01/10/11 are Layer III/II/I
    bitrate_index, rate_index = (third >> 4) & 15, (third >> 2) & 3
    if version == 1 or layer == 4 or bitrate_index in (0, 15) or rate_index == 3:
        return None
    bitrate = MPEG_BITRATES[(version, layer)][bitrate_index] * 1000
    rate = MPEG_RATES[version][rate_index]
    padding = (third >> 1) & 1
    if layer == 1:
        length = (12 * bitrate // rate + padding) * 4
        samples = 384
    elif layer == 2:
        length = 144 * bitrate // rate + padding
        samples = 1152
    else:
        length = (144 if version == 3 else 72) * bitrate // rate + padding
        samples = 1152 if version == 3 else 576
    return {"version": version, "layer": layer, "bitrate": bitrate, "rate": rate, "length": length,
            "samples": samples, "channels": 1 if (third >> 6) == 3 else 2,
            "mode": (third >> 6) & 3}


def mpeg_info(data):
    """Walks MPEG audio frames after an optional ID3v2 tag and averages their bitrates."""
    pos = 0
    tag_bytes = 0
    if data[:3] == b"ID3" and len(data) >= 10:
        size = ((data[6] & 127) << 21) | ((data[7] & 127) << 14) | ((data[8] & 127) << 7) | (data[9] & 127)
        pos = tag_bytes = 10 + size + (10 if data[5] & 0x10 else 0)
    frames = 0
    frame_bytes = 0
    seconds = 0.0
    bitrates = set()
    first = None
    vbr_tag = None
    walking = False
    while pos + 4 <= len(data) and frames < MAX_FRAMES:
        frame = mpeg_frame(data, pos)
        if frame is None:
            if walking:
                break
            pos += 1
            continue
        end = pos + frame["length"]
        if end + 4 <= len(data):
            following = mpeg_frame(data, end)
            if following is None or any(following[key] != frame[key] for key in ("version", "layer", "rate")):
                if walking:
                    break
                pos += 1
                continue
        if not walking:
            first = frame
            # A Xing/Info header, when present, sits where the first frame's side info would be.
            side = (17 if frame["channels"] == 1 else 32) if frame["version"] == 3 else (9 if frame["channels"] == 1 else 17)
            marker = data[pos + 4 + side:pos + 8 + side]
            vbr_tag = marker.decode("ascii", "replace") if marker in (b"Xing", b"Info") else None
        frames += 1
        frame_bytes += frame["length"]
        seconds += frame["samples"] / frame["rate"]
        bitrates.add(frame["bitrate"])
        pos = end
        walking = True
        if end >= len(data):
            break
    if frames < 3:
        return None
    return {
        "codec": "MP3" if first["layer"] == 3 else "MP2" if first["layer"] == 2 else "MP1",
        "bitrate_kbps": round(frame_bytes * 8 / seconds / 1000, 1),
        "header_bitrate_kbps": first["bitrate"] // 1000,
        "vbr": len(bitrates) > 1 or (vbr_tag == "Xing"),
        "vbr_tag": vbr_tag,
        "sample_rate": first["rate"],
        "channels": first["channels"],
        "frames": frames,
        "seconds_parsed": round(seconds, 3),
        "tag_bytes": tag_bytes,
    }


def adts_info(data):
    """Walks ADTS AAC frames and averages their bitrates (latm/raw AAC is not handled)."""
    pos = frames = frame_bytes = 0
    first_bytes = 0
    rate = channels = profile = None
    walking = False
    while pos + 7 <= len(data) and frames < MAX_FRAMES:
        if data[pos] != 0xFF or data[pos + 1] & 0xF6 != 0xF0:
            if walking:
                break
            pos += 1
            continue
        length = ((data[pos + 3] & 3) << 11) | (data[pos + 4] << 3) | (data[pos + 5] >> 5)
        header = (data[pos + 1] & 1) * 7 + 7
        if length < header:
            if walking:
                break
            pos += 1
            continue
        if not walking:
            profile = (data[pos + 2] >> 6) & 3
            rate = AAC_RATES[(data[pos + 2] >> 2) & 15] if ((data[pos + 2] >> 2) & 15) < len(AAC_RATES) else None
            channels = ((data[pos + 2] & 1) << 2) | ((data[pos + 3] >> 6) & 3)
            if not rate or profile == 3 or not 1 <= channels <= 7:
                return None
            first_bytes = length
        frames += 1
        frame_bytes += length
        pos += length
        walking = True
    if frames < 3:
        return None
    seconds = frames * 1024 / rate
    return {
        "codec": "AAC",
        "bitrate_kbps": round(frame_bytes * 8 / seconds / 1000, 1),
        "header_bitrate_kbps": round(first_bytes * 8 * rate / 1024 / 1000, 1),
        "vbr": False,
        "sample_rate": rate,
        "channels": channels,
        "adts_profile": profile,
        "frames": frames,
        "seconds_parsed": round(seconds, 3),
    }


def ogg_info(data):
    """Reads the codec identification header and derives the bitrate from page granule positions.

    A live stream is joined mid-way, so the first audio page already carries a large absolute
    granule position; header pages carry 0, and only the distance between the first audio page and
    the last complete page counts."""
    if data[:4] != b"OggS":
        return None
    pos, pages, codec, ident = 0, [], None, None
    while data[pos:pos + 4] == b"OggS" and pos + 27 <= len(data):
        segments = data[pos + 26]
        body = 27 + segments + sum(data[pos + 27:pos + 27 + segments])
        if pos + body > len(data):
            break
        packet = data[pos + 27 + segments:pos + body]
        if codec is None and packet[:7] == b"\x01vorbis" and len(packet) >= 30:
            nominal = int.from_bytes(packet[20:24], "little", signed=True)
            codec, ident = "Ogg Vorbis", {"sample_rate": int.from_bytes(packet[12:16], "little"), "channels": packet[11],
                                          "nominal_kbps": nominal / 1000 if nominal > 0 else None}
        elif codec is None and packet[:8] == b"OpusHead" and len(packet) >= 19:
            codec, ident = "Opus", {"sample_rate": 48000, "channels": packet[9]}
        elif codec is None and packet[:5] == b"\x7fFLAC" and len(packet) >= 47:
            # STREAMINFO: 20-bit sample rate, 3-bit channel count minus one, 5-bit sample depth minus one.
            codec = "Ogg FLAC"
            ident = {"sample_rate": (packet[27] << 12) | (packet[28] << 4) | (packet[29] >> 4),
                     "channels": ((packet[29] >> 1) & 7) + 1, "bits": (((packet[29] & 1) << 4) | (packet[30] >> 4)) + 1}
        pages.append((pos, int.from_bytes(data[pos + 6:pos + 14], "little", signed=True)))
        pos += body
    if codec is None or not ident.get("sample_rate"):
        return None
    audio_pages = [page for page in pages if page[1] > 0]
    if len(audio_pages) < 2 or pages[-1][1] <= 0:
        return None
    start_bytes, start_granule = audio_pages[0]
    end_bytes, end_granule = pages[-1]
    seconds = (end_granule - start_granule) / ident["sample_rate"]
    if seconds <= 0.2:
        return None
    return {
        "codec": codec,
        "bitrate_kbps": round((end_bytes - start_bytes) * 8 / seconds / 1000, 1),
        "header_bitrate_kbps": ident.get("nominal_kbps"),
        "vbr": True,
        "sample_rate": ident["sample_rate"],
        "channels": ident["channels"],
        "bits": ident.get("bits"),
        "frames": len(audio_pages),
        "seconds_parsed": round(seconds, 3),
    }


def flac_info(data):
    """Reads the STREAMINFO block."""
    if data[:4] != b"fLaC" or len(data) < 42:
        return None
    if data[4] & 0x7F != 0:
        return None
    stream = data[8:8 + 34]
    rate = (stream[10] << 12) | (stream[11] << 4) | (stream[12] >> 4)
    channels = ((stream[12] >> 1) & 7) + 1
    bits = ((stream[12] & 1) << 4) | (stream[13] >> 4)
    total = int.from_bytes(stream[13:18], "big") & ((1 << 36) - 1)
    return {"codec": "FLAC", "bitrate_kbps": None, "vbr": True, "sample_rate": rate, "channels": channels,
            "bits": bits, "samples": total}


def mp4_info(head, tail=b"", size=None):
    """Duration from the mvhd box; the box is searched in the head first and then in a tail range."""
    for data in (head, tail):
        index = data.find(b"mvhd")
        if index < 0 or index + 24 > len(data):
            continue
        version = data[index + 4]
        try:
            if version == 1:
                rate = int.from_bytes(data[index + 20:index + 24], "big")
                duration = int.from_bytes(data[index + 24:index + 32], "big")
            else:
                rate = int.from_bytes(data[index + 16:index + 20], "big")
                duration = int.from_bytes(data[index + 20:index + 24], "big")
        except Exception:
            continue
        if rate and duration and 0 < duration / rate < 60 * 60 * 12:
            seconds = duration / rate
            return {"codec": "M4A/AAC" if b"mp4a" in head + tail else "MP4 audio", "sample_rate": None, "channels": None,
                    "seconds_total": round(seconds, 3), "bitrate_kbps": round(size * 8 / seconds / 1000, 1) if size else None,
                    "container_bitrate": True}
    return None


def detect(data):
    head = data[:16]
    if head[:3] == b"ID3":
        return "mpeg"
    if head[:4] == b"OggS":
        return "ogg"
    if head[:4] == b"fLaC":
        return "flac"
    if head[4:8] == b"ftyp":
        return "mp4"
    if head[:4] == b"\x1aE\xdf\xa3":
        return "webm"
    if head[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "wav"
    if data.lstrip()[:7] == b"#EXTM3U":
        return "hls"
    # A live relay starts sending from the middle of a frame, so the first bytes of a stream are
    # the tail of a frame and the first real header sits a few hundred bytes in.
    index = data.find(b"\xff", 0, 65536)
    while index >= 0:
        frame = mpeg_frame(data, index)
        if frame and (index + frame["length"] + 4 > len(data) or mpeg_frame(data, index + frame["length"])):
            return "mpeg"
        if index + 7 <= len(data) and data[index + 1] & 0xF6 == 0xF0:
            length = ((data[index + 3] & 3) << 11) | (data[index + 4] << 3) | (data[index + 5] >> 5)
            following = data[index + length:index + length + 2]
            if length >= 7 and (index + length + 2 > len(data) or (following[0] == 0xFF and following[1] & 0xF6 == 0xF0)):
                return "aac"
        index = data.find(b"\xff", index + 1, 65536)
    return None


def analyze(data, tail=b"", size=None):
    """Best effort description of the audio in `data` (a prefix of the stream or file)."""
    kind = detect(data)
    if kind == "mpeg":
        return mpeg_info(data)
    if kind == "aac":
        return adts_info(data)
    if kind == "ogg":
        return ogg_info(data)
    if kind == "flac":
        return flac_info(data)
    if kind == "mp4":
        return mp4_info(data, tail, size)
    if kind == "hls":
        return {"codec": "HLS", "bitrate_kbps": None}
    if kind == "webm":
        return {"codec": "WebM", "bitrate_kbps": None, "sample_rate": None, "channels": None}
    return None
