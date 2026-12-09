import Link from 'next/link'
import styles from './MarketingFooter.module.scss'
import SignupCta from '@/components/SignupCta/SignupCta'

export default function MarketingFooter() {
  const year = new Date().getFullYear()

  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <p className={styles.copy}>© {year} EatForkful. Recipes worth repeating.</p>
        <nav className={styles.links} aria-label="Footer navigation">
          <Link href="/about" prefetch={false} className={styles.link}>About</Link>
          <Link href="/blog" prefetch={false} className={styles.link}>Blog</Link>
          <Link href="/privacy" prefetch={false} className={styles.link}>Privacy Policy</Link>
          <Link href="/terms" prefetch={false} className={styles.link}>Terms</Link>
          <Link href="/login" className={styles.link}>Log in</Link>
          <SignupCta className={styles.link} openLabel="Create a free account" />
        </nav>
      </div>
    </footer>
  )
}
