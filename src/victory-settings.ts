import type { Observation, Pack } from './types'
import { hasDeployed, victoryBase, victoryOptions, type VictoryOptions } from './victory'
import { dialog, icon } from './ui'
import { eliminationRule, eliminationLimit, relayRule } from './victory-copy'
import './victory.css'

export function victorySettings() {
  return `<fieldset class="win-rules">
    <legend>Victory rules</legend>
    <div>
      <label>Win condition<select name="victory">
        <option value="vp">Victory points</option><option value="elimination">Elimination</option>
      </select></label>
      <label>Target VP<input type="number" name="goal" required min="1" max="30" inputmode="numeric"></label>
      <label>Round cap<input type="number" name="rounds" required min="1" max="20" inputmode="numeric"></label>
      <button type="button" data-defaults>${icon('reset')} Defaults</button>
    </div>
    <p aria-live="polite"></p>
  </fieldset>`
}

export function bindVictory(form: HTMLFormElement, pack: Pack, initial = pack) {
  const field = form.querySelector<HTMLFieldSetElement>('.win-rules')!
  field.hidden = field.disabled = pack.id.startsWith('custom.')
  if (field.hidden) return
  const defaults = victoryBase(pack)
  const mode = field.querySelector('select')!
  const goal = field.querySelector<HTMLInputElement>('[name=goal]')!
  const rounds = field.querySelector<HTMLInputElement>('[name=rounds]')!
  function explain() {
    const elimination = mode.value === 'elimination'
    goal.parentElement!.hidden = goal.disabled = elimination
    field.querySelector('p')!.textContent = elimination
      ? eliminationRule + ' ' + eliminationLimit + ' ' + relayRule
      : 'Each held site scores 1 VP after two passes. Reach the target or lead at the round cap. Ties draw.'
  }
  const lengths = {vp:defaults.rules.rounds, elimination:20}
  let previous: VictoryOptions['mode']
  function set(content: Pack) {
    const settings = victoryOptions(content)
    mode.value = previous = settings.mode
    lengths.vp = defaults.rules.rounds
    lengths.elimination = 20
    goal.defaultValue = String(settings.goal)
    goal.valueAsNumber = settings.goal
    rounds.valueAsNumber = settings.rounds
    explain()
  }
  mode.onchange = () => {
    if (rounds.validity.valid) lengths[previous] = rounds.valueAsNumber
    previous = mode.value === 'vp' ? 'vp' : 'elimination'
    rounds.valueAsNumber = lengths[previous]
    explain()
  }
  field.querySelector('button')!.onclick = () => set(defaults)
  set(initial)
}

export function readVictory(form: HTMLFormElement): VictoryOptions {
  const data = new FormData(form)
  const mode = data.get('victory') === 'elimination' ? 'elimination' : 'vp'
  const goal = form.querySelector<HTMLInputElement>('[name=goal]')!
  const vp = goal.valueAsNumber
  return {mode,goal:Number.isInteger(vp) && vp >= 1 && vp <= 30 ? vp : Number(goal.defaultValue),rounds:Number(data.get('rounds'))}
}

export function forces(v: Observation, seat: string) {
  const army = v.pieces.filter(piece => piece.owner === seat)
  return {count:army.length, hp:army.reduce((sum,p) => sum + p.hp, 0)}
}

export function eliminationStatus(pack: Pack, v: Observation) {
  if (!['A','B'].every(seat => hasDeployed(pack,v,seat))) return 'Elimination starts once both sides deploy.'
  const empty = ['A','B'].find(seat => !forces(v,seat).count)
  if (!empty) return 'Clear the enemy force by round end.'
  if (v.self === empty && v.legal.some(order => order.kind === 'deploy'))
    return 'Deploy now. Ending the round empty can cost you the match.'
  return 'Seat ' + empty + ' has no pieces in play. Two passes check for reinforcements.'
}

export function showVictory(pack: Pack, v: Observation) {
  const {elimination,goal,rounds} = pack.rules
  dialog(elimination ? 'Elimination' : 'Victory points', `<section class="victory-info">
    <small>Round ${v.round} of ${rounds}</small>
    ${elimination ? `<h2>${eliminationStatus(pack,v)}</h2>
      <p>${eliminationRule}</p><p>${eliminationLimit}</p><p>${relayRule}</p>`
      : `<h2>First to ${goal} VP</h2>
      <p>Hold a gold site with a mobile piece at round end to earn 1 VP. Two consecutive passes end a round.</p>
      <p>The higher score wins when either side reaches ${goal} VP or round ${rounds} ends. Equal scores draw.</p>`}
    <div>${['A','B'].map(seat=>{
      const army = forces(v,seat)
      return `<b class="${seat}">Seat ${seat} · ${elimination ? army.count+' in play · '+army.hp+' HP' : v.players[seat].vp+' VP'}</b>`
    }).join('')}</div>
  </section>`)
}
