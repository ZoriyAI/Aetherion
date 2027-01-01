package ai.aetherion.rules

/**
 * Pure typed criterion composed by rule owners such as [SneakAttack]. It carries no campaign state
 * or rule registry and does not replace the owning rule's admission, resource or effect invariants.
 * Operators preserve left-to-right short-circuit evaluation and propagate the first exception unchanged.
 */
internal fun interface Specification<T> {
    /** Reads supplied facts without rolling, spending resources or mutating the candidate. */
    fun isSatisfiedBy(candidate: T): Boolean

    /** Evaluates [other] only when this criterion accepts the same candidate. */
    fun and(other: Specification<T>): Specification<T> = Specification { isSatisfiedBy(it) && other.isSatisfiedBy(it) }

    /** Evaluates [other] only when this criterion rejects the same candidate. */
    fun or(other: Specification<T>): Specification<T> = Specification { isSatisfiedBy(it) || other.isSatisfiedBy(it) }
}
