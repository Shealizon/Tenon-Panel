"""Build ordinary local projects with the Lean verifier and no model calls."""

from contextvars import ContextVar

from tenon_runtime import Session
from tenon_runtime.cli import parser, start
from tenon_runtime.proof import ProofProject
from tenon_runtime.scope import materialize
from tenon_runtime.state import RunError


def claim(key, statement, signature):
    return dict(
        id=key,
        statement=statement,
        target=dict(
            workspace="main",
            file=f"Main/{key}.lean",
            decl=f"Main.{key}",
            header=f"import Init\n\ntheorem Main.{key} {signature} := by",
        ),
    )


def create(home, name, task, *, inventory=False):
    """Use the regular fresh-project defaults. Never launch a supervisor or an agent."""
    args = parser().parse_args(
        [
            "start",
            "--home",
            str(home),
            "--system-env",
            "basic",
            "--owner",
            "llm" if inventory else "human",
            "--problem",
            task["statement"],
            "--goal",
            "request" if inventory else task["id"],
            "--paused",
        ]
    )
    args.run = args.model = None
    return start(args, title=name, intake={"language": locale.get()})


def worker(db, role, task=None):
    with Session.open(db.id, home=db.home) as owner:
        scope = {"task": task} if task else {}
        owner.call("role.grant", name="local", grant=role, **scope)
    return Session.open(db.id, home=db.home, role=role, task=task)


def prove(db, key, proof):
    with worker(db, "prover", key) as prover:
        result = prover.call("proof.submit", proof=proof)
        if not result["accepted"]:
            raise RunError("示例引理未通过 Lean 核验")


locale = ContextVar("locale", default="en")


def text(en, zh):
    return zh if locale.get() == "zh-CN" else en


def even(home, name):
    root = claim(
        "even",
        text(
            "Prove that the product of two consecutive natural numbers is even.",
            "证明相邻两个自然数的积是偶数。",
        ),
        "(n : Nat) : 2 ∣ n * (n + 1)",
    )
    lemma = claim(
        "parity",
        text("One of n and n + 1 is even.", "n 与 n + 1 中至少有一个偶数。"),
        "(n : Nat) : 2 ∣ n ∨ 2 ∣ n + 1",
    )
    db = create(home, name, root)
    with worker(db, "manager") as manager:
        manager.call(
            "plan.route",
            task=root["id"],
            target=root["target"],
            via=text("An even factor makes the product even.", "利用偶数因子证明乘积为偶数。"),
            children=[lemma],
            steps=[
                text("Find an even factor by considering parity.", "按奇偶性找出偶数因子。"),
                text(
                    "Split into two cases and use divisibility under multiplication.",
                    "分两种情形，利用整除对乘法的封闭性。",
                ),
            ],
        )
    prove(db, "parity", "omega")
    db.state(
        "paused",
        text(
            "Parity lemma verified. The product remains to be proved.",
            "奇偶性引理已核验，尚需证明乘积为偶数。",
        ),
    )
    return db


def add(home, name):
    task = claim(
        "add",
        text(
            "For natural numbers a and b, prove (a + b) + 1 = (b + a) + 1.",
            "给定自然数 a 和 b，证明 (a + b) + 1 = (b + a) + 1。",
        ),
        "(a b : Nat) : (a + b) + 1 = (b + a) + 1",
    )
    lemma = claim(
        "swap",
        text("For natural numbers a and b, a + b = b + a.", "对任意自然数 a 和 b，a + b = b + a。"),
        "(a b : Nat) : a + b = b + a",
    )
    db = create(home, name, task)
    with worker(db, "manager") as manager:
        manager.call(
            "plan.route",
            task="add",
            target=task["target"],
            via=text(
                "Apply the successor function to both sides of the commutativity lemma.",
                "对加法交换律等式两边同时应用后继函数。",
            ),
            children=[lemma],
            steps=[
                text("Use Nat.add_comm to swap the summands.", "用 Nat.add_comm 交换两个加数。"),
                text("Apply congrArg Nat.succ to the equality.", "对得到的等式使用 congrArg Nat.succ。"),
            ],
        )
    prove(db, "swap", "exact Nat.add_comm a b")
    prove(db, "add", "exact congrArg Nat.succ (Main.swap a b)")
    return db


def refute(db, key, proof):
    negative = key + "-refutation"
    prove(db, negative, proof)
    # Use the same exact frozen-negation check as the supervisor. Manual
    # submissions do not run the supervisor's frontier-notification loop.
    if ProofProject.open(db.project).refutations().get(key) != negative:
        raise RuntimeError("Missing verified negation")
    db.event(
        "refuted",
        "system:verifier",
        goal=key,
        role="verifier",
        actor="system:verifier",
        actor_type="system",
        detail=text(
            f"Lean verified {negative}, the negation of the claim.",
            f"原声明的否定 {negative} 已通过正式核验。",
        ),
    )


def prime(home, name):
    task = claim(
        "prime",
        text("Every prime number is odd.", "所有素数都是奇数。"),
        ": ∀ n : Nat, (2 ≤ n ∧ ∀ d : Nat, d ∣ n → d = 1 ∨ d = n) → n % 2 = 1",
    )
    db = create(home, name, task, inventory=True)
    project = ProofProject.open(db.project)
    with Session._internal(db, project, "owner") as owner:
        scope = owner.call(
            "scope.assign",
            items=[dict(goal="prime", statement=task["statement"], start=0, end=0)],
            assumptions=text(
                "A prime is a natural number at least 2 whose only divisors are 1 and itself.",
                "素数是不小于 2 且只有 1 和自身两个正因数的自然数。",
            ),
            instruction=text(
                "Prove the claim or give a verified counterexample.", "证明命题，或给出经过核验的反例。"
            ),
        )
    materialize(db, project, scope)
    with worker(db, "manager") as manager:
        manager.call("proof.declare", task="prime", **task["target"])
        manager.call("task.refute", task="prime", reason=text("Check the prime 2.", "检验素数 2。"))
    refute(
        db,
        "prime",
        """intro h
have h2 := h 2 ⟨by decide, by
  intro d hd
  have hle := Nat.le_of_dvd (by decide : 0 < 2) hd
  have hne : d ≠ 0 := by
    intro h0
    subst d
    simp at hd
  omega⟩
omega""",
    )
    db.state("blocked", text("The number 2 is prime and even.", "2 是素数，也是偶数。"))
    return db


def sqrt(home, name):
    task = claim(
        "sqrtTwo",
        text(
            "Prove √2 is irrational in integer form. If m and n are natural numbers and n > 0, then m² ≠ 2n².",
            "证明 √2 无理性的整数形式。给定自然数 m、n 且 n > 0，证明 m² ≠ 2n²。",
        ),
        "(n : Nat) : ∀ m : Nat, 0 < n → m * m ≠ 2 * (n * n)",
    )
    lemma = claim(
        "halve",
        text("If m² = 2n², write m = 2k and deduce n² = 2k².", "若 m² = 2n²，则可写成 m = 2k，且 n² = 2k²。"),
        "(m n : Nat) (h : m * m = 2 * (n * n)) : ∃ k : Nat, m = 2 * k ∧ n * n = 2 * (k * k)",
    )
    db = create(home, name, task)
    with worker(db, "manager") as manager:
        manager.call(
            "plan.route",
            task=task["id"],
            target=task["target"],
            via=text("Use strong induction on the positive denominator n.", "对正分母 n 作强归纳。"),
            children=[lemma],
            steps=[
                text("Use parity to halve m.", "用奇偶性把 m 减半。"),
                text("Apply the lemma again to halve n.", "再次应用引理，把 n 减半。"),
                text(
                    "The smaller denominator contradicts the induction hypothesis.",
                    "新的分母更小，与归纳假设矛盾。",
                ),
            ],
        )
    prove(
        db,
        "halve",
        """have hm : m % 2 = 0 := by
  have ht := congrArg (fun x : Nat => x % 2) h
  change (m * m) % 2 = (2 * (n * n)) % 2 at ht
  rw [Nat.mul_mod, Nat.mul_mod 2] at ht
  by_cases ho : m % 2 = 1
  · rw [ho] at ht
    simp at ht
  · omega
have hk : m = 2 * (m / 2) := by omega
refine ⟨m / 2, hk, ?_⟩
refine Nat.eq_of_mul_eq_mul_left (by decide : 0 < 2) ?_
calc
  2 * (n * n) = m * m := h.symm
  _ = (2 * (m / 2)) * (2 * (m / 2)) := congrArg (fun a => a * a) hk
  _ = 2 * (2 * (m / 2 * (m / 2))) := by ac_rfl""",
    )
    prove(
        db,
        "sqrtTwo",
        """induction n using Nat.strongRecOn with
| ind n ih =>
  intro m hn h
  obtain ⟨u, _, hu⟩ := Main.halve m n h
  obtain ⟨v, hv, hv'⟩ := Main.halve n u hu
  exact ih v (by omega) u (by omega) hv'""",
    )
    return db


def route(home, name):
    task = claim(
        "grow",
        text("Prove n < n + n + 1 for every natural number n.", "证明对所有自然数 n 都有 n < n + n + 1。"),
        "(n : Nat) : n < n + n + 1",
    )
    false = claim(
        "strict",
        text("Doubling strictly increases every natural number.", "每个自然数加倍后都严格增大。"),
        "(n : Nat) : n < n + n",
    )
    safe = claim(
        "weak",
        text("Doubling never decreases a natural number.", "每个自然数加倍后都不小于原数。"),
        "(n : Nat) : n ≤ n + n",
    )
    db = create(home, name, task)
    with worker(db, "manager") as manager:
        manager.call(
            "plan.route",
            task="grow",
            target=task["target"],
            via=text("Try proving strict growth before adding one.", "尝试在加一之前就证明严格增大。"),
            children=[false],
            steps=[text("Check n < n + n.", "检验 n < n + n。")],
        )
        manager.call(
            "task.refute",
            task="strict",
            reason=text("Both sides are zero at n = 0.", "当 n = 0 时两边均为零。"),
        )
    refute(db, "strict", "intro h\nexact (Nat.lt_irrefl 0) (h 0)")
    with Session.open(db.id, home=home, role="manager") as manager:
        manager.call(
            "plan.replan",
            task="grow",
            via=text(
                "Use n ≤ n + n instead. Adding one on the right gives strict inequality.",
                "改证 n ≤ n + n，再对右侧加一即可得到严格不等式。",
            ),
            children=[dict(id="weak", statement=safe["statement"], kind="leaf")],
        )
        manager.call("proof.declare", task="weak", **safe["target"])
    prove(db, "weak", "exact Nat.le_add_right n n")
    prove(db, "grow", "exact Nat.lt_succ_of_le (Main.weak n)")
    return db
