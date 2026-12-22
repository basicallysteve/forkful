import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { signUp, login, trackLoginAttempt, getUser, updateNutritionGoal, updateMealSlots, updateUserPassword } from './users'
import { defaultMealSlots } from '@/constants/userPreferences'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`

const pool = new Pool({
  connectionString,
})

async function clearUsers() {
  // Scoped: only attempts for ITest users, or user-less attempts from the IPs this suite uses.
  await pool.query("DELETE FROM login_attempts WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itest%')");
  await pool.query("DELETE FROM login_attempts WHERE user_id IS NULL AND ip_address IN ('127.0.0.1', '10.0.0.1', '10.0.0.2', '192.168.1.1', '192.168.2.1')");
  await pool.query("DELETE FROM users WHERE username LIKE 'itest%'");
}

describe('users integration tests', () => {
    afterEach(async () => {
        await clearUsers()
    })
    afterAll(async () => {
        await pool.end()
    })

    it('should sign up a new user', async () => {
        const user = {
            username: 'itestuser',
            email: 'itestUser@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        }
        const newUser = await signUp(user)
        expect(newUser.username).toBe(user.username)
        expect(newUser.email).toBe(user.email)
    })

    it('should not allow duplicate email', async () => {
        const user1 = {
            username: 'itestuser1',
            email: 'itestUser@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        }
        const user2 = {
            username: 'itestuser2',
            email: 'itestUser@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        }
        await signUp(user1)
        await expect(signUp(user2)).rejects.toThrow('Email already in use')
    })

    it('should not allow duplicate username', async () => {
        const user1 = {
            username: 'itestuser',
            email: 'itestUser@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        }
        const user2 = {
            username: 'itestuser',
            email: 'itestUser2@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        }
        await signUp(user1)
        await expect(signUp(user2)).rejects.toThrow('Username already in use')
    })  

    it("should hash the user's password", async () => {
        const user = {
            username: 'itestuser',
            email: 'itestUser@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        }
        const newUser = await signUp(user)
        expect(newUser.password).not.toBe(user.password)
    })

    it('should store cuisine preferences and dietary restrictions', async () => {
        const user = {
            username: 'itestuser',
            email: 'itestUser@gmail.com',
            password: 'password123',
            cuisinePreferences: ['Italian', 'Mexican'],
            dietaryRestrictions: ['Vegetarian', 'Gluten-Free'],
        }
        const newUser = await signUp(user)
        expect(newUser.cuisinePreferences).toEqual(user.cuisinePreferences)
        expect(newUser.dietaryRestrictions).toEqual(user.dietaryRestrictions)
    })

    it('should default a new user to an empty nutrition goal', async () => {
        const newUser = await signUp({
            username: 'itestgoal',
            email: 'itestgoal@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        })
        expect(newUser.nutritionGoal).toEqual({ calories: null, protein: null, carbs: null, fat: null, fiber: null })
    })

    it('should write and read back a full nutrition goal', async () => {
        const newUser = await signUp({
            username: 'itestgoal',
            email: 'itestgoal@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        })
        await updateNutritionGoal(Number(newUser.id), { calories: 2200, protein: 165, carbs: 220, fat: 70, fiber: 32.5 })
        const reloaded = await getUser(Number(newUser.id))
        expect(reloaded?.nutritionGoal).toEqual({ calories: 2200, protein: 165, carbs: 220, fat: 70, fiber: 32.5 })
    })

    it('should persist per-field nullability of the nutrition goal', async () => {
        const newUser = await signUp({
            username: 'itestgoal',
            email: 'itestgoal@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        })
        // Only a calorie goal — every macro left unset.
        await updateNutritionGoal(Number(newUser.id), { calories: 1900, protein: null, carbs: null, fat: null, fiber: null })
        const reloaded = await getUser(Number(newUser.id))
        expect(reloaded?.nutritionGoal).toEqual({ calories: 1900, protein: null, carbs: null, fat: null, fiber: null })
    })

    it('should clear a previously set nutrition goal', async () => {
        const newUser = await signUp({
            username: 'itestgoal',
            email: 'itestgoal@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        })
        await updateNutritionGoal(Number(newUser.id), { calories: 2000, protein: 150, carbs: 200, fat: 60, fiber: 30 })
        await updateNutritionGoal(Number(newUser.id), { calories: null, protein: null, carbs: null, fat: null, fiber: null })
        const reloaded = await getUser(Number(newUser.id))
        expect(reloaded?.nutritionGoal).toEqual({ calories: null, protein: null, carbs: null, fat: null, fiber: null })
    })

    it('should seed the four default meal slots on account creation', async () => {
        const newUser = await signUp({
            username: 'itestuser',
            email: 'itestUser@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        })
        expect(newUser.mealSlots).toEqual(defaultMealSlots)
    })

    it('should round-trip meal slots in their configured order', async () => {
        const newUser = await signUp({
            username: 'itestuser',
            email: 'itestUser@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        })
        const reordered = ['Dinner', 'Breakfast', 'Second Breakfast', 'Lunch']
        await updateMealSlots(Number(newUser.id), reordered)
        const fetched = await getUser(Number(newUser.id))
        expect(fetched?.mealSlots).toEqual(reordered)
    })

    it('should login a user successfully', async () => {
        const user = {
            username: 'itestlogin',
            email: 'itestlogin@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: []
        }
        await signUp(user)
        const loggedIn = await login({ username: 'itestlogin', password: 'password123', ipAddress: '127.0.0.1' })
        expect(loggedIn.username).toBe('itestlogin')
    })

    it('should change the password when the new one is strong, and log in with it', async () => {
        const created = await signUp({
            username: 'itestpwchange',
            email: 'itestpwchange@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: [],
        })
        await updateUserPassword({ userId: Number(created.id), currentPassword: 'password123', newPassword: 'Str0ng-new-pass!' })
        const loggedIn = await login({ username: 'itestpwchange', password: 'Str0ng-new-pass!', ipAddress: '127.0.0.1' })
        expect(loggedIn.username).toBe('itestpwchange')
        await expect(login({ username: 'itestpwchange', password: 'password123', ipAddress: '127.0.0.1' })).rejects.toThrow('Invalid username or password')
    })

    it('should reject login for non-existent user', async () => {
        await expect(login({ username: 'itestnonexistent', password: 'password123', ipAddress: '127.0.0.1' })).rejects.toThrow('Invalid username or password')
    })

    it('should reject login with wrong password', async () => {
        const user = {
            username: 'itestlogin2',
            email: 'itestlogin2@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: []
        }
        await signUp(user)
        await expect(login({ username: 'itestlogin2', password: 'wrongpassword', ipAddress: '127.0.0.1' })).rejects.toThrow('Invalid username or password')
    })

    it('should block login after 5 failed attempts for the same user', async () => {
        const user = {
            username: 'itestlogin3',
            email: 'itestlogin3@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: []
        }
        const newUser = await signUp(user)

        for (let i = 0; i < 5; i++) {
            await trackLoginAttempt({ userId: Number(newUser.id), successful: false, ipAddress: '10.0.0.1' })
        }

        await expect(login({ username: 'itestlogin3', password: 'password123', ipAddress: '10.0.0.2' })).rejects.toThrow('Too many failed login attempts. Please try again later.')
    })

    it('should block login after 5 failed attempts from the same IP', async () => {
        const user = {
            username: 'itestlogin4',
            email: 'itestlogin4@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: []
        }
        const newUser = await signUp(user)

        for (let i = 0; i < 5; i++) {
            await trackLoginAttempt({ userId: Number(newUser.id), successful: false, ipAddress: '192.168.1.1' })
        }

        // Different username, same IP — should still be blocked
        await expect(login({ username: 'itestnonexistent', password: 'password123', ipAddress: '192.168.1.1' })).rejects.toThrow('Too many failed login attempts. Please try again later.')
    })

    it('should not block login attempts from a different IP', async () => {
        const user = {
            username: 'itestlogin5',
            email: 'itestlogin5@gmail.com',
            password: 'password123',
            cuisinePreferences: [],
            dietaryRestrictions: []
        }
        await signUp(user)

        // Record 5 failures against the source IP only (no userId), so the IP rate limit
        // triggers for 192.168.2.1 without also hitting the per-user rate limit.
        for (let i = 0; i < 5; i++) {
            await trackLoginAttempt({ successful: false, ipAddress: '192.168.2.1' })
        }

        // Different IP — should not be blocked by the IP rate limit or per-user rate limit
        const loggedIn = await login({ username: 'itestlogin5', password: 'password123', ipAddress: '192.168.2.2' })
        expect(loggedIn.username).toBe('itestlogin5')
    })
})