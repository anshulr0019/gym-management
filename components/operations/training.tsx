"use client";

import { useState } from "react";
import { tenderFields } from "@/lib/operations/fields";
import { ActionPanel, memberField, OperationForm, reason, type Field } from "./forms";
import { day, gymDate, label, money, row, rows, str, time, type Data, type Role } from "@/lib/operations/shared";
import { ImageUpload, PrivatePhoto } from "./images";
import { Empty, Stat, Table, Trend } from "./display";
import { toChoices } from "./billing";

export function StaffCards({ people }: { people: Data[] }) {
  const staffForm = (person: Data) => <OperationForm action="staff.save" initial={person.profile_id ? { id: person.profile_id } : {}} fields={[
    ...(person.profile_id ? [] : [{ key: "handle", label: "Existing account handle", required: true }]),
    { key: "role", choices: [["manager", "Manager"], ["front_desk", "Front desk"], ["trainer", "Trainer"]], value: str(person.role) || "front_desk", required: true },
    { key: "salary_paise", label: "Monthly salary (₹)", type: "money", value: Number(person.salary_paise ?? 0) / 100 },
    { key: "commission_kind", label: "Commission rule", choices: [["fixed", "Fixed per session"], ["percent", "Percentage of paid PT revenue"]],
      value: str(person.commission_kind) || "fixed", required: true },
    { key: "commission_value", label: "Value in paise or basis points", help: "₹100 is 10,000 paise. Ten percent is 1,000 basis points.", type: "number", value: Number(person.commission_value ?? 0) },
    { key: "active", label: "Studio access enabled", type: "boolean", value: person.active !== false },
  ]} confirm="Apply these permissions immediately to the existing KD Fitness account." submit="Review access"/>;
  return <div className="stack"><ActionPanel title="Grant staff access" open>{staffForm({})}</ActionPanel>
    <div className="ops-button-row"><OperationForm action="staff.shift" kind="inline" submit="Start my shift"/>
      <OperationForm action="staff.shift" initial={{ end: true }} kind="inline" submit="End my shift"/></div>
    {people.filter(person => person.role !== "owner").map(person =>
      <ActionPanel key={str(person.profile_id)} title={`${str(person.name)} · ${label(str(person.role))} · ${person.active ? "Active" : "Disabled"}`}>
        {staffForm(person)}</ActionPanel>)}
  </div>;
}

export function PTPanel({ data, coaches, role, member }: { data: Data; coaches: Data[]; role: Role; member?: string }) {
  const packs = rows(data.packs);
  const sessions = rows(data.sessions);
  const columns = ["full_name", "valid_until", ["remaining", "Sessions available"]] as (string | [string, string])[];
  if (role !== "trainer") columns.push("price_paise");
  const total = sessions.filter(item => item.status === "done").reduce((sum, item) => sum + Number(item.commission_paise ?? 0), 0);
  return <div className="stack">
    {role !== "front_desk" && <Stat label={role === "trainer" ? "Your commission in this date range" : "Commission in this date range"} value={money(total)}/>}
    {role !== "trainer" && <ActionPanel title="Add a PT pack">
      <OperationForm action="pt.pack" initial={member ? { member_id: member } : {}} fields={[
        ...(member ? [] : [memberField]), { key: "trainer_id", label: "Trainer", choices: toChoices(coaches), required: true },
        { key: "sessions", type: "number", min: 1, required: true }, { key: "valid_until", type: "date", required: true },
        { key: "amount_paise", label: "Pack price (₹)", type: "money", required: true },
        { key: "paid_paise", label: "Received (₹)", type: "money" }, { key: "promised_by", label: "Balance promised by", type: "date" }, ...tenderFields,
      ]} confirm="Create the PT pack and record the invoice and payment details."/>
    </ActionPanel>}
    <ActionPanel title="Book a session"><OperationForm action="pt.book" fields={[
      { key: "id", label: "PT pack", choices: packs.filter(item => Number(item.remaining) > 0).map(item =>
        [str(item.id), `${str(item.full_name)} · ${str(item.remaining)} left`]), required: true },
      { key: "starts_at", label: "Start time (IST)", type: "datetime-local", required: true },
      { key: "minutes", label: "Duration (minutes)", type: "number", value: 60, min: 15, max: 120 },
    ]}/></ActionPanel>
    <h2 className="subhead">Packs</h2><Table data={packs} columns={columns}/>
    <h2 className="subhead">Sessions</h2>
    {sessions.length ? sessions.map(item => <article className="card ops-record stack" key={str(item.id)}>
      <div className="ops-record-top"><div><h3>{str(item.full_name)}</h3><p>{day(item.starts_at)} · {time(item.starts_at)}</p></div><small>{label(str(item.status))}</small></div>
      {role !== "front_desk" && (item.status === "requested" || item.status === "booked") && <div className="ops-button-row">
        <OperationForm action="pt.session" initial={{ id: item.id, status: item.status === "requested" ? "booked" : "done" }} kind="inline"
          submit={item.status === "requested" ? "Accept booking" : "Mark completed"}/>
        <OperationForm action="pt.session" initial={{ id: item.id, status: "cancelled" }} kind="danger" confirm="Cancel this PT booking." submit="Cancel session"/>
      </div>}
    </article>) : <Empty>No sessions in this date range.</Empty>}
  </div>;
}

export function Requests({ items }: { items: Data[] }) {
  return items.length ? items.map(item => <article className="card ops-record stack" key={str(item.id)}>
    <div className="ops-record-top"><div><h3>{str(item.full_name)}</h3><p>{label(str(item.kind))}</p></div><small>{day(item.created_at)}</small></div>
    <p>{item.kind === "phone" ? str(row(item.details).phone) : item.kind === "freeze"
      ? `${day(row(item.details).start_on)} to ${day(row(item.details).end_on)} · ${str(row(item.details).reason)}` : str(row(item.details).note)}</p>
    <div className="ops-button-row">
      <OperationForm action="member_request.decide" initial={{ id: item.id, approve: true }} confirm="Approve this member request." submit="Review approval"/>
      <OperationForm action="member_request.decide" initial={{ id: item.id, approve: false }} fields={[{ ...reason, required: false }]}
        confirm="Decline this member request." submit="Decline" kind="inline"/>
    </div></article>) : <Empty>No open member requests.</Empty>;
}

export function ProgramPanel({ data, library, member }: { data: Data; library: Data; member?: string }) {
  const [kind, setKind] = useState("workout");
  const entries = rows(kind === "workout" ? library.exercises : library.foods);
  const [parts, setParts] = useState<{ title: string; item: string; sets: string; reps: string; rest: string }[]>([
    { title: "", item: "", sets: "", reps: "", rest: "" },
  ]);
  const change = (index: number, key: keyof typeof parts[number], value: string) => setParts(parts.map((item, i) => i === index ? { ...item, [key]: value } : item));
  const templates = rows(data.templates);
  return <div className="stack">
    <ActionPanel title="Build a template">
      <label>Template type<select value={kind} onChange={event => { setKind(event.target.value); setParts([{ title: "", item: "", sets: "", reps: "", rest: "" }]); }}>
        <option value="workout">Workout</option><option value="diet">Diet</option></select></label>
      <OperationForm action="program.save" fields={[{ key: "name", label: "Template name", required: true }]} initial={{ kind }}
        shape={payload => {
          if (parts.some(item => !item.item.trim() || !item.title.trim() || kind === "workout" && (!item.sets || !item.reps))) throw new Error("Enter a heading and item for each line, including sets and reps for exercises.");
          const groups = [...new Set(parts.map(item => item.title.trim()))];
          return { ...payload, definition: groups.map(title => ({ title, items: parts.filter(part => part.title.trim() === title)
            .map(part => {
              const food = entries.find(item => item.name === part.item);
              return kind === "workout" ? { name: part.item, sets: part.sets, reps: part.reps, rest: part.rest }
                : { name: part.item, portion: part.sets || food?.portion, calories: part.reps || food?.calories, protein: part.rest || food?.protein_grams, style: food?.style };
            }) })) };
        }} extra={<div className="stack">
          <datalist id="ops-program-library">{entries.map(entry => <option key={str(entry.name)} value={str(entry.name)} label={str(entry.muscle ?? entry.style)}/>)}</datalist>
          {parts.map((part, index) => <fieldset className="ops-fields studio-fieldset" key={index}>
            <legend>{kind === "workout" ? "Exercise" : "Food"} {index + 1}</legend>
            <label>{kind === "workout" ? "Day name" : "Meal name"}<input value={part.title} onChange={event => change(index, "title", event.target.value)} required/></label>
            <label>{kind === "workout" ? "Exercise" : "Food"}<input list="ops-program-library" value={part.item} onChange={event => change(index, "item", event.target.value)} required/></label>
            <label>{kind === "workout" ? "Sets" : "Portion"}<input value={part.sets} onChange={event => change(index, "sets", event.target.value)}/></label>
            <label>{kind === "workout" ? "Reps" : "Approx. kcal"}<input value={part.reps} onChange={event => change(index, "reps", event.target.value)}/></label>
            <label>{kind === "workout" ? "Rest (seconds)" : "Approx. protein (g)"}<input value={part.rest} onChange={event => change(index, "rest", event.target.value)}/></label>
            {parts.length > 1 && <button type="button" className="button button--ghost" onClick={() => setParts(parts.filter((_, i) => i !== index))}>Remove line</button>}
          </fieldset>)}
          <button type="button" className="button button--ghost" disabled={parts.length >= 30}
            onClick={() => setParts([...parts, { title: parts.at(-1)?.title ?? "", item: "", sets: "", reps: "", rest: "" }])}>Add line</button>
        </div>}/>
    </ActionPanel>
    <ActionPanel title="Assign to a member">
      <OperationForm action="program.assign" initial={member ? { member_id: member } : {}} fields={[
        ...(member ? [] : [memberField]), { key: "id", label: "Template", choices: toChoices(templates), required: true },
      ]} submit="Assign template"/>
    </ActionPanel>
    <h2 className="subhead">Assigned plans</h2>
    {rows(data.assignments).map(item => <ActionPanel title={`${str(item.full_name)} · ${str(item.name)}`} key={str(item.id)}><ProgramEntries item={item}/><ActionPanel title="Edit for this member"><AssignmentEditor item={item}/></ActionPanel></ActionPanel>)}
    {!rows(data.assignments).length && <Empty>No active assignments.</Empty>}
  </div>;
}

function AssignmentEditor({ item }: { item: Data }) {
  const [definition, setDefinition] = useState(rows(item.definition));
  const keys = item.kind === "workout" ? ["name", "sets", "reps", "rest"] : ["name", "portion", "calories", "protein", "style"];
  return <OperationForm action="program.customise" initial={{ id: item.id }} shape={data => ({ ...data, definition })} submit="Save member edits"
    extra={<div className="stack">{definition.map((block, index) => <fieldset key={index} className="stack studio-fieldset">
      <legend>{str(block.title)}</legend>
      <label>{item.kind === "workout" ? "Day name" : "Meal name"}<input value={str(block.title)} required
        onChange={event => setDefinition(definition.map((entry, position) => index === position ? { ...entry, title: event.target.value } : entry))}/></label>
      {rows(block.items).map((entry, entryIndex) => <div key={entryIndex} className="ops-fields">{keys.map(key => <label key={key}>{label(key)}
        <input value={str(entry[key])} required={["name", "sets", "reps"].includes(key)} onChange={event => {
          const updated = rows(block.items).map((current, position) => position === entryIndex ? { ...current, [key]: event.target.value } : current);
          setDefinition(definition.map((current, position) => position === index ? { ...current, items: updated } : current));
        }}/></label>)}</div>)}
    </fieldset>)}</div>}/>;
}

export function ProgramEntries({ item, complete, completed = [] }: { item: Data; complete?: boolean; completed?: Data[] }) {
  return <div className="stack">{rows(item.definition).map((part, index) => <div className="ops-program-section" key={index}>
    <div className="row between"><h3>{str(part.title)}</h3>
      {complete && item.kind === "workout" && (completed.some(log => log.assignment_id === item.id && log.entry === index && log.day === gymDate())
        ? <small>Done today</small> : <OperationForm action="self.workout_done" initial={{ id: item.id, entry: index }} kind="inline" submit="Mark done"/>)}</div>
    <ul>{rows(part.items).map((entry, itemIndex) => <li key={itemIndex}><strong>{str(entry.name)}</strong>
      <span>{item.kind === "workout" ? `${str(entry.sets)} × ${str(entry.reps)}${entry.rest ? ` · ${str(entry.rest)} sec rest` : ""}`
        : [str(entry.portion), entry.calories != null && `~${str(entry.calories)} kcal`, entry.protein != null && `~${str(entry.protein)} g protein`, entry.style && label(str(entry.style))].filter(Boolean).join(" · ")}</span></li>)}</ul>
  </div>)}</div>;
}

export function MeasurementPanel({ items, member }: { items: Data[]; member?: string }) {
  return <div className="stack">
    <ActionPanel title="Record measurements" open>
      <OperationForm action="measurement.save" initial={member ? { member_id: member } : {}} fields={[
        ...(member ? [] : [memberField]), { key: "day", label: "Date", type: "date", value: gymDate(), required: true },
        ...(["weight_kg", "body_fat", "chest", "waist", "hips", "arm", "thigh"].map(key => ({
          key, type: "number", label: key === "weight_kg" ? "Weight (kg)" : key === "body_fat" ? "Body fat (%)" : `${label(key)} (cm)`, min: 1,
        })) as Field[]),
      ]} success={value => <ImageUpload id={str(value.id)} purpose="ops_progress" label="Private progress photo"/>}/>
    </ActionPanel>
    {member && <><MeasurementHistory items={items}/>{items.slice(0, 10).map(item => <ActionPanel key={str(item.id)} title={`Photo · ${day(item.taken_on)}`}>
      <ImageUpload id={str(item.id)} purpose="ops_progress" label="Private progress photo"/>
    </ActionPanel>)}</>}
  </div>;
}

export function MeasurementHistory({ items }: { items: Data[] }) {
  const [metric, setMetric] = useState("weight_kg");
  if (!items.length) return <Empty>No measurements recorded yet.</Empty>;
  return <div className="stack">
    <label>Chart metric<select value={metric} onChange={event => setMetric(event.target.value)}>
      {["weight_kg", "body_fat", "chest", "waist", "hips", "arm", "thigh"].map(key => <option key={key} value={key}>{label(key)}</option>)}
    </select></label>
    <Trend data={[...items].reverse()} x="taken_on" y={metric} name={label(metric)}/>
    <div className="ops-button-row">{items.flatMap(item => Array.isArray(item.photo_keys) ? item.photo_keys.map(key => <PrivatePhoto key={str(key)} image={str(key)} description={`Progress photo · ${day(item.taken_on)}`}/>) : [])}</div>
    <Table data={items} columns={["taken_on", ["weight_kg", "kg"], ["body_fat", "% fat"], ["chest", "Chest (cm)"], ["waist", "Waist (cm)"], ["hips", "Hips (cm)"], ["arm", "Arm (cm)"], ["thigh", "Thigh (cm)"]]}/>
  </div>;
}
