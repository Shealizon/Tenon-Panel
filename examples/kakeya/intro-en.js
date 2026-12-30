import { isEnglish } from './i18n.js?v=0.23.1-r1'

// Only the prose is translated. All timings, sources, choices, project settings
// and confirmation flags belong to the original eight-message transcript.
const answer = String.raw`## Progress on the Kakeya conjecture

As of **December 2026**, the latest public sources report a proof in three dimensions. Proofs in higher dimensions have been announced and still need independent verification.

### 1. The conjecture

If a set $K\subseteq\mathbb R^n$ contains a unit line segment in every direction, then its Hausdorff dimension satisfies

$$\dim_H(K)=n.$$

### 2. Status by dimension

| Dimension | Status | Main result |
|---|---|---|
| Two | ✅ Proved | Davies, 1971 |
| Three | ✅ Proved | Hong Wang and Joshua Zahl, 2025 [1] |
| Four | 🟡 Proof released, awaiting verification | OpenAI, October 2026 [3] |
| All dimensions | 🟡 Proof announced, awaiting independent verification | OpenAI, October 2026 [4] |

### 3. Key developments

**February 2025 · Proof in three dimensions**

Hong Wang and Joshua Zahl proved that a Kakeya set in three dimensions satisfies

$$\dim_H(K)=\dim_M(K)=3.$$

Paper [arXiv:2502.17655](https://arxiv.org/abs/2502.17655) [1]

**January 2026 · A shorter proof in three dimensions**

Larry Guth, Hong Wang and Joshua Zahl gave a streamlined proof.

Paper [arXiv:2601.14411](https://arxiv.org/abs/2601.14411) [2]

**October 2026 · Announcement of a proof in all dimensions**

OpenAI announced that it had solved the Kakeya conjecture in all dimensions by proving the local smoothing conjecture in all dimensions. It also released a formal proof in Lean. [4]

The sources I found do not establish whether independent verification or peer review is complete.

### 4. Conclusion

**The three-dimensional Kakeya conjecture has been proved. A proof in all dimensions has been announced. Publication, formal verification and independent confirmation by the mathematical community are distinct milestones.**

For a formalization in Tenon, I recommend starting with the streamlined 2026 proof in three dimensions [2] and following the verification of the Lean proof in all dimensions.`

const options = [
  'Full proof in three dimensions using the streamlined 2026 paper (recommended)',
  'Full proof in all dimensions',
  'Full proof in four dimensions',
  'Formalize only the definitions and the statement of the conjecture',
]

const messages = [
  { text: 'Look up the latest progress on the Kakeya conjecture.' },
  { text: answer },
  { text: 'Formalize this result.' },
  {
    text: 'Which version of the Kakeya conjecture would you like to formalize?',
    prompt: 'Choose one',
    options,
  },
  { text: options[0] },
  {
    text: 'I retrieved the TeX source of the streamlined 2026 paper [1]. The paper relies on the earlier sticky Kakeya theorem. I included a proof of that theorem in the draft so the result will be unconditional. This is a difficult, long-term formalization project. Please confirm the plan to begin.',
  },
  { text: 'I updated the task.' },
  { text: 'I updated the task.' },
]

const title = 'A full Lean formalization of the three-dimensional Kakeya conjecture (Guth–Wang–Zahl, 2026)'

const problem = String.raw`Use Lean 4 and Mathlib to formalize the complete proof of the Kakeya set conjecture in three dimensions. Use the paper A streamlined proof of the Kakeya set conjecture in R³ by Guth, Wang and Zahl (arXiv:2601.14411v2) as the main reference.

Final goal. Let $K\subseteq\mathbb R^3$ be compact. Suppose that for every unit vector $v$ there is an $x\in\mathbb R^3$ such that $\{x+tv:0\le t\le1\}\subseteq K$. Prove that $\dim_H(K)=\dim_M(K)=3$, including the equality of both lower and upper Minkowski dimensions to 3.

Scope of the proof
1. Define three-dimensional Euclidean space, Besicovitch sets, families of tubes, density in convex sets, maximum density, shadings, covering numbers and the relevant notions of dimension. Connect these definitions to the existing ones in Mathlib.
2. Build the full proof dependency graph from the attachment. Formalize the arguments from geometric measure theory and combinatorial geometry, including scale decomposition, rescaling, control of clustering and induction.
3. Prove the main theorem of the paper, thmkak, in full. For every $\beta>0$ there is an $\eta>0$ such that for all sufficiently small $\delta>0$, any family of tubes and shading satisfying $\Delta_{max}(\mathbb T)\le\delta^{-\eta}$ and $\lambda(\mathbb T,Y)\ge\delta^\eta$ satisfies $|U(\mathbb T,Y)|\ge\delta^\beta|\mathbb T||T|$. Account for all parameter dependencies, measurability requirements and hypotheses.
4. Prove the external results the paper relies on, including the sticky Kakeya theorem and the generalizations it needs. Prove every result that Mathlib does not already supply. Do not assume external results without proof. If the available references are insufficient, record the missing material and the step it blocks.
5. Give the full deduction of the Hausdorff and Minkowski dimension statements from the tube volume estimates, including separation of directions, discretization, covering arguments and passage to the limit.
6. Deliver a complete proof that the Lean kernel can check, together with an explanation of the dependencies. Do not use sorry, admit, custom axioms or circular dependencies. Do not strengthen the assumptions, weaken the conclusion or assume key theorems. Label partial and conditional results separately. Neither counts as completion.`

export function localizedIntro(intro, english = isEnglish()) {
  if (!english) return intro
  return {
    ...intro,
    title,
    problem,
    messages: intro.messages.map((entry, index) => ({ ...entry, ...messages[index] })),
  }
}
