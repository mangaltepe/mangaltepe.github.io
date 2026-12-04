import json, io, base64, zipfile
from PIL import Image
from studio.pixels import uri, pack
from studio.volume.spec import DNA, Intent, fixture, read_dna
from studio.volume.render import PixelBackend
from studio.volume.motion.plan import Choreography, Controls, playback_plan
from studio.volume.motion.solver import Performer
from studio.volume.model import Model
from studio.volume.motion.presets import PRESETS, make_plan
from studio.volume.art.plan import Art, direct, playback

def result(data):
    return json.dumps(data, ensure_ascii=False)

def dispatch(raw):
    q = json.loads(raw)
    op = q["op"]
    if op == "init":
        return result(dict(presets=PRESETS, dna_schema=DNA.model_json_schema(), motion_schema=Choreography.model_json_schema()))
    if op == "compile_concepts":
        data = q["data"]
        if not isinstance(data, dict) or not isinstance(data.get("concepts"), list) or len(data["concepts"]) != 5:
            raise ValueError("Expected exactly five concepts")
        output = []
        for i, c in enumerate(data["concepts"]):
            values = {k: c[k] for k in ("name","build","headwear","weapon","cloak","hair")}
            values["seed"] = 139 + i * 73
            values["colors"] = {"cloth": c["cloth"], "lining": c["lining"], "steel": c["metal"]}
            output.append(DNA.model_validate(values).model_dump(mode="json"))
        if len({c["name"].strip().casefold() for c in output}) != 5:
            raise ValueError("Concept names must be distinct")
        return result(output)
    if op in ("compile_direction", "validate_score"):
        d = read_dna(q["dna"])
        if getattr(d,"rig_type",None) == "static":
            raise ValueError("Static DNA cannot be animated")
        if op == "compile_direction":
            data = dict(q["data"])
            preset, expression = data.pop("preset"), data.pop("expression")
            if preset not in PRESETS:
                raise ValueError("Expected a supported preset")
            Art(expression=expression)
            controls = Controls.model_validate(data)
            m = make_plan(preset, d, controls)
        else:
            m = Choreography.model_validate(q["data"])
        actor = Performer(d, Model(d).rig, m, 1)
        for i in range(17):
            actor.sample(i/16)
        if op == "compile_direction":
            return result(dict(preset=preset, expression=expression, score=m.model_dump(mode="json")))
        return result(m.model_dump(mode="json"))
    if op == "concepts":
        ds = [read_dna(d) for d in q["dna"]] if q.get("dna") is not None else [fixture(i) for i in range(5)]
        if not 1 <= len(ds) <= 5:
            raise ValueError("Choose 1–5 concepts")
        out = []
        for d in ds:
            r = PixelBackend(d)
            im = r.frame(Intent(action="Idle"), 0, (96,96), 32)
            out.append(dict(name=d.name, dna=d.model_dump(mode="json"), image=uri(im)))
        return result(out)
    if op == "render":
        d = read_dna(q["dna"])
        if getattr(d,"rig_type",None) == "static":
            raise ValueError("Static DNA cannot be animated")
        direction = q.get("direction") or {}
        score = direction.get("score") or q.get("score")
        m = Choreography.model_validate(score) if score else make_plan(q["preset"], d)
        # Preset loop behavior is retained; explicit loop closes one-shot motion.
        closed = bool(q["loop"] or m.periodic)
        art = Art(profile=q["style"], exposure="ones", expression=direction.get("expression","Grounded"))
        motion = playback(direct(m,art),closed)
        renderer = PixelBackend(d)
        size = int(q["size"])
        count = int(q["count"])
        if size not in (64,96,128) or count not in (8,12,16,24,32):
            raise ValueError("Unsupported size or frame count")
        frames = []
        for i in range(count):
            im = renderer.frame(motion, i/max(1,count-int(not closed)), (size,size), float(q["yaw"]), 1)
            if not im.getbbox():
                raise ValueError("Empty rendered frame")
            frames.append(im)
        sheet = pack(frames, min(8,count))
        return result(dict(frames=[uri(f) for f in frames], sheet=uri(sheet), motion=motion.model_dump(mode="json"), loop=closed, size=size, columns=min(8,count)))
    if op == "export":
        clip=q["clip"]
        size=clip["size"]
        cols=clip["columns"]
        count=len(clip["frames"])
        fps=max(1,min(60,int(q["fps"])))
        data=dict(fps=fps,loop=clip["loop"],frames=[dict(x=(i%cols)*size,y=(i//cols)*size,width=size,height=size,duration_ms=1000/fps,pivot=[0.5,0]) for i in range(count)])
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,"w",zipfile.ZIP_DEFLATED) as z:
            z.writestr("sheet.png",base64.b64decode(clip["sheet"].split(",")[1]))
            z.writestr("animation.json",json.dumps(data,indent=2))
            z.writestr("character.json",json.dumps(q["dna"],indent=2))
            z.writestr("motion.json",json.dumps(clip["motion"],indent=2))
            for i,f in enumerate(clip["frames"]):
                z.writestr(f"frames/frame_{i:03}.png",base64.b64decode(f.split(",")[1]))
        return result(base64.b64encode(buf.getvalue()).decode())
    raise ValueError("Unknown operation")
